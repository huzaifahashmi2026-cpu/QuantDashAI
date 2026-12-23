import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import ccxt from 'ccxt';
import dotenv from 'dotenv';
import WebSocket, { WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
  type AISignalAnalysis,
  type Candle,
  type DataSource,
  type TickerUpdate,
  type Timeframe,
  type TradePrint,
  type WsClientMessage,
  type WsServerMessage,
} from './src/types/market';
import { generateQuantSignal } from './src/utils/signals';
import { getLatestIndicatorSnapshot } from './src/utils/indicators';
import { runBacktest, DEFAULT_BACKTEST_PARAMS } from './src/utils/backtester';

dotenv.config();

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '64kb' }));

const PORT = Number(process.env.PORT) || 3000;
const SYMBOL_ALLOWLIST = new Set<string>(DEFAULT_SYMBOLS);
const TIMEFRAME_ALLOWLIST = new Set<Timeframe>(SUPPORTED_TIMEFRAMES);

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

function sanitizeSymbol(raw: unknown): string {
  if (typeof raw !== 'string') return 'BTC/USDT';
  const upper = raw.trim().toUpperCase();
  if (SYMBOL_ALLOWLIST.has(upper)) return upper;
  return 'BTC/USDT';
}

function sanitizeTimeframe(raw: unknown): Timeframe {
  if (typeof raw !== 'string') return '1h';
  const tf = raw.trim().toLowerCase() as Timeframe;
  if (TIMEFRAME_ALLOWLIST.has(tf)) return tf;
  return '1h';
}

function sanitizeLimit(raw: unknown, fallback = 300): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(60, Math.min(500, Math.round(n)));
}

function resolveBaseUrl(req?: express.Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid env APP_URL
    }
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.headers.host || `localhost:${PORT}`;
    if (/^[a-zA-Z0-9.:-]+$/.test(host) && (proto === 'http' || proto === 'https')) {
      return `${proto}://${host}`;
    }
  }
  return `http://localhost:${PORT}`;
}

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&apos;');
}

// =========================================================================
// Public Market Data Layer (CCXT Multi-Exchange with Cache & Demo Fallback)
// =========================================================================

const binance = new ccxt.binance({ enableRateLimit: true, timeout: 8000 });
const coinbase = new ccxt.coinbase({ enableRateLimit: true, timeout: 8000 });
const kraken = new ccxt.kraken({ enableRateLimit: true, timeout: 8000 });

const COINBASE_MAP: Record<string, string> = {
  'BTC/USDT': 'BTC/USD',
  'ETH/USDT': 'ETH/USD',
  'SOL/USDT': 'SOL/USD',
  'BNB/USDT': 'BNB/USD',
  'XRP/USDT': 'XRP/USD',
  'ADA/USDT': 'ADA/USD',
  'AVAX/USDT': 'AVAX/USD',
  'LINK/USDT': 'LINK/USD',
  'DOGE/USDT': 'DOGE/USD',
};

const BASE_DEMO_PRICES: Record<string, number> = {
  'BTC/USDT': 96420,
  'ETH/USDT': 3420,
  'SOL/USDT': 218.5,
  'BNB/USDT': 685.2,
  'XRP/USDT': 2.48,
  'ADA/USDT': 0.94,
  'AVAX/USDT': 42.15,
  'LINK/USDT': 24.8,
  'DOGE/USDT': 0.362,
};

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildDeterministicFallbackCandles(symbol: string, timeframe: Timeframe, limit: number): Candle[] {
  const stepMs = TIMEFRAME_MS[timeframe];
  const now = Math.floor(Date.now() / stepMs) * stepMs;
  const seed = symbol.split('').reduce((a, ch) => a + ch.charCodeAt(0) * 31, timeframe.length * 997);
  const rand = seededRandom(seed);
  const basePrice = BASE_DEMO_PRICES[symbol] ?? 100;
  const volFactor = timeframe === '1d' ? 0.032 : timeframe === '4h' ? 0.018 : timeframe === '1h' ? 0.01 : 0.005;

  const candles: Candle[] = [];
  let price = basePrice * 0.88;
  for (let i = 0; i < limit; i++) {
    const t = now - (limit - 1 - i) * stepMs;
    const cycle = Math.sin(i * 0.14) * 0.006 + Math.cos(i * 0.045) * 0.004;
    const shock = (rand() - 0.485) * volFactor * 2.2;
    const open = price;
    const close = Math.max(basePrice * 0.35, open * (1 + cycle + shock));
    const wickUp = Math.abs(rand()) * volFactor * open * 0.9;
    const wickDown = Math.abs(rand()) * volFactor * open * 0.9;
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(basePrice * 0.2, Math.min(open, close) - wickDown);
    const volume = (basePrice > 1000 ? 450 : basePrice > 50 ? 18500 : 950000) * (0.45 + rand() * 1.45);
    candles.push({ time: t, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

interface CacheEntry {
  candles: Candle[];
  source: DataSource;
  exchange: string;
  fetchedAt: number;
}

const candleCache = new Map<string, CacheEntry>();
const tickerState = new Map<string, TickerUpdate>();
let activeExchangeLabel = 'Connecting…';
let activeDataSource: DataSource = 'binance-ws';

async function fetchOHLCVWithFallback(
  symbol: string,
  timeframe: Timeframe,
  limit: number
): Promise<CacheEntry> {
  const key = `${symbol}:${timeframe}:${limit}`;
  const cached = candleCache.get(key);
  const ttl = timeframe === '15m' ? 20_000 : 45_000;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return cached;
  }

  // Attempt 1: Binance
  try {
    const raw = await binance.fetchOHLCV(symbol, timeframe, undefined, limit);
    if (raw.length > 0) {
      const candles = formatOhlcv(raw);
      const entry: CacheEntry = { candles, source: 'binance-ws', exchange: 'Binance', fetchedAt: Date.now() };
      candleCache.set(key, entry);
      updateTickerFromCandles(symbol, candles, 'binance-ws');
      return entry;
    }
  } catch (err) {
    console.warn(`Binance OHLCV unavailable for ${symbol} ${timeframe}:`, (err as Error).message?.slice(0, 120));
  }

  // Attempt 2: Coinbase (USD pair mapping)
  const cbPair = COINBASE_MAP[symbol];
  if (cbPair) {
    try {
      const raw = await coinbase.fetchOHLCV(cbPair, timeframe, undefined, limit);
      if (raw.length > 0) {
        const candles = formatOhlcv(raw);
        const entry: CacheEntry = { candles, source: 'coinbase-ws', exchange: 'Coinbase', fetchedAt: Date.now() };
        candleCache.set(key, entry);
        updateTickerFromCandles(symbol, candles, 'coinbase-ws');
        return entry;
      }
    } catch (err) {
      console.warn(`Coinbase OHLCV unavailable for ${cbPair} ${timeframe}:`, (err as Error).message?.slice(0, 120));
    }
  }

  // Attempt 3: Kraken
  try {
    const krPair = symbol.replace('/USDT', '/USD');
    const raw = await kraken.fetchOHLCV(krPair, timeframe, undefined, Math.min(limit, 300));
    if (raw.length > 0) {
      const candles = formatOhlcv(raw);
      const entry: CacheEntry = { candles, source: 'kraken-ws', exchange: 'Kraken', fetchedAt: Date.now() };
      candleCache.set(key, entry);
      updateTickerFromCandles(symbol, candles, 'kraken-ws');
      return entry;
    }
  } catch (err) {
    console.warn(`Kraken OHLCV unavailable for ${symbol}:`, (err as Error).message?.slice(0, 120));
  }

  // Fallback: deterministic demo snapshot clearly labeled
  const candles = buildDeterministicFallbackCandles(symbol, timeframe, limit);
  const entry: CacheEntry = { candles, source: 'demo-feed', exchange: 'Demo Feed', fetchedAt: Date.now() };
  candleCache.set(key, entry);
  updateTickerFromCandles(symbol, candles, 'demo-feed');
  return entry;
}

function formatOhlcv(raw: Array<Array<number | undefined>>): Candle[] {
  return raw
    .filter((c) => typeof c[0] === 'number' && typeof c[4] === 'number')
    .map((c) => ({
      time: c[0] as number,
      open: c[1] as number,
      high: c[2] as number,
      low: c[3] as number,
      close: c[4] as number,
      volume: (c[5] as number) ?? 0,
    }));
}

function updateTickerFromCandles(symbol: string, candles: Candle[], source: DataSource) {
  if (candles.length === 0) return;
  const last = candles[candles.length - 1];
  const ref = candles[Math.max(0, candles.length - 25)];
  const recent = candles.slice(-24);
  const high24h = Math.max(...recent.map((c) => c.high));
  const low24h = Math.min(...recent.map((c) => c.low));
  const volume24h = recent.reduce((s, c) => s + c.volume, 0);
  const change24h = ref.close > 0 ? ((last.close - ref.close) / ref.close) * 100 : 0;
  const spread = last.close * 0.00018;

  const existing = tickerState.get(symbol);
  if (existing && source === 'demo-feed' && existing.source !== 'demo-feed') return;

  tickerState.set(symbol, {
    symbol,
    price: last.close,
    change24h,
    high24h,
    low24h,
    volume24h,
    bid: last.close - spread,
    ask: last.close + spread,
    timestamp: Date.now(),
    source,
  });
}

function mergeTickIntoCachedCandles(symbol: string, price: number, qty: number, ts: number) {
  for (const [key, entry] of candleCache.entries()) {
    if (!key.startsWith(`${symbol}:`)) continue;
    const parts = key.split(':');
    const tf = parts[1] as Timeframe;
    const stepMs = TIMEFRAME_MS[tf] ?? 3_600_000;
    const bucket = Math.floor(ts / stepMs) * stepMs;
    const last = entry.candles[entry.candles.length - 1];
    if (!last) continue;

    if (bucket > last.time) {
      entry.candles.push({
        time: bucket,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: qty,
      });
      if (entry.candles.length > 500) {
        entry.candles.shift();
      }
    } else {
      last.close = price;
      if (price > last.high) last.high = price;
      if (price < last.low) last.low = price;
      last.volume += qty;
    }
  }
}

// Seed initial tickers immediately for instant watchlist paint
for (const sym of DEFAULT_SYMBOLS) {
  const seedCandles = buildDeterministicFallbackCandles(sym, '1h', 60);
  updateTickerFromCandles(sym, seedCandles, 'demo-feed');
}

// =========================================================================
// WebSocket Hub (Server-to-Client Real-Time Multiplexer)
// =========================================================================

interface ClientSub {
  ws: WebSocket;
  symbol: string;
  timeframe: Timeframe;
  lastSignalBroadcast: number;
}

const clients = new Map<WebSocket, ClientSub>();

function sendJson(ws: WebSocket, payload: WsServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastAll(payload: WsServerMessage) {
  const serialized = JSON.stringify(payload);
  for (const ws of clients.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastTickForSymbol(
  symbol: string,
  ticker: TickerUpdate,
  trade?: TradePrint
) {
  tickerState.set(symbol, ticker);
  const tickMsg = JSON.stringify({ type: 'tick', symbol, ticker } satisfies WsServerMessage);
  const tradeMsg = trade ? JSON.stringify({ type: 'trade', symbol, trade } satisfies WsServerMessage) : null;

  for (const [ws, sub] of clients.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    ws.send(tickMsg);
    if (sub.symbol !== symbol) continue;
    if (tradeMsg) ws.send(tradeMsg);

    const cacheKey = `${sub.symbol}:${sub.timeframe}:300`;
    const entry = candleCache.get(cacheKey);
    if (entry && entry.candles.length > 0) {
      const latestCandle = entry.candles[entry.candles.length - 1];
      sendJson(ws, {
        type: 'candle',
        symbol: sub.symbol,
        timeframe: sub.timeframe,
        candle: latestCandle,
        source: ticker.source,
      });

      const now = Date.now();
      if (now - sub.lastSignalBroadcast >= 650) {
        sub.lastSignalBroadcast = now;
        const signal = generateQuantSignal(sub.symbol, sub.timeframe, entry.candles, ticker.source);
        if (signal) {
          sendJson(ws, { type: 'signal', symbol: sub.symbol, timeframe: sub.timeframe, signal });
        }
      }
    }
  }
}

// =========================================================================
// Upstream Real-Time Exchange WebSockets (Binance -> Coinbase -> Fallback)
// =========================================================================

let upstreamWs: WebSocket | null = null;
let upstreamMode: 'binance' | 'coinbase' | 'fallback' = 'binance';
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let fallbackInterval: ReturnType<typeof setInterval> | null = null;
let lastUpstreamTickTs = 0;

function stopFallbackFeed() {
  if (fallbackInterval) {
    clearInterval(fallbackInterval);
    fallbackInterval = null;
  }
}

function startFallbackDemoFeed() {
  if (fallbackInterval) return;
  upstreamMode = 'fallback';
  activeDataSource = 'demo-feed';
  activeExchangeLabel = 'Demo Feed';
  broadcastAll({
    type: 'status',
    connected: true,
    source: 'demo-feed',
    exchange: 'Demo Feed',
    message: 'Live exchange stream unreachable from this network. Streaming real-time tick simulation.',
  });

  fallbackInterval = setInterval(() => {
    if (clients.size === 0) return;
    const symList = [...new Set([...clients.values()].map((c) => c.symbol))];
    // Rotate through subscribed symbols + 1 watchlist symbol per tick
    const randWatch = DEFAULT_SYMBOLS[Math.floor(Math.random() * DEFAULT_SYMBOLS.length)];
    const targets = [...new Set([...symList, randWatch])];

    for (const sym of targets) {
      const prev = tickerState.get(sym);
      if (!prev) continue;
      const drift = (Math.random() - 0.498) * (sym === 'BTC/USDT' ? 0.0009 : 0.0014);
      const nextPrice = Math.max(prev.price * 0.5, prev.price * (1 + drift));
      const qty = (sym === 'BTC/USDT' ? 0.02 + Math.random() * 0.35 : 0.5 + Math.random() * 14);
      const now = Date.now();
      const spread = nextPrice * 0.00018;

      const ticker: TickerUpdate = {
        ...prev,
        price: nextPrice,
        high24h: Math.max(prev.high24h, nextPrice),
        low24h: Math.min(prev.low24h, nextPrice),
        volume24h: prev.volume24h + qty,
        change24h: prev.change24h + drift * 100,
        bid: nextPrice - spread,
        ask: nextPrice + spread,
        timestamp: now,
        source: 'demo-feed',
      };

      const trade: TradePrint = {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        symbol: sym,
        price: nextPrice,
        quantity: qty,
        side: drift >= 0 ? 'buy' : 'sell',
        timestamp: now,
      };

      mergeTickIntoCachedCandles(sym, nextPrice, qty, now);
      broadcastTickForSymbol(sym, ticker, trade);
    }
  }, 950);
}

function connectCoinbaseUpstream() {
  if (upstreamWs) {
    try { upstreamWs.terminate(); } catch { /* noop */ }
    upstreamWs = null;
  }
  upstreamMode = 'coinbase';
  const productIds = DEFAULT_SYMBOLS.map((s) => COINBASE_MAP[s]).filter(Boolean);
  const reverseMap = new Map<string, string>(
    Object.entries(COINBASE_MAP).map(([sym, cb]) => [cb, sym])
  );

  const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com');
  upstreamWs = ws;

  const openTimeout = setTimeout(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      ws.terminate();
      startFallbackDemoFeed();
    }
  }, 6000);

  ws.on('open', () => {
    clearTimeout(openTimeout);
    stopFallbackFeed();
    activeDataSource = 'coinbase-ws';
    activeExchangeLabel = 'Coinbase WS';
    ws.send(JSON.stringify({ type: 'subscribe', product_ids: productIds, channels: ['ticker'] }));
    broadcastAll({
      type: 'status',
      connected: true,
      source: 'coinbase-ws',
      exchange: 'Coinbase WS',
      message: 'Connected to live Coinbase Exchange WebSocket stream.',
    });
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type !== 'ticker' || !msg.product_id || !msg.price) return;
      const symbol = reverseMap.get(msg.product_id);
      if (!symbol) return;

      const price = Number(msg.price);
      const open24 = Number(msg.open_24h) || price;
      const change24h = open24 > 0 ? ((price - open24) / open24) * 100 : 0;
      const qty = Number(msg.last_size) || 0;
      const now = Date.now();
      lastUpstreamTickTs = now;

      const ticker: TickerUpdate = {
        symbol,
        price,
        change24h,
        high24h: Number(msg.high_24h) || price,
        low24h: Number(msg.low_24h) || price,
        volume24h: Number(msg.volume_24h) || 0,
        bid: Number(msg.best_bid) || price,
        ask: Number(msg.best_ask) || price,
        timestamp: now,
        source: 'coinbase-ws',
      };

      const trade: TradePrint = {
        id: String(msg.trade_id ?? `${now}-${symbol}`),
        symbol,
        price,
        quantity: qty,
        side: msg.side === 'sell' ? 'sell' : 'buy',
        timestamp: now,
      };

      mergeTickIntoCachedCandles(symbol, price, qty, now);
      broadcastTickForSymbol(symbol, ticker, trade);
    } catch {
      // ignore malformed upstream frame
    }
  });

  ws.on('error', () => {
    clearTimeout(openTimeout);
  });

  ws.on('close', () => {
    clearTimeout(openTimeout);
    if (Date.now() - lastUpstreamTickTs > 15_000) {
      startFallbackDemoFeed();
    }
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      connectBinanceUpstream();
    }, 30_000);
  });
}

function connectBinanceUpstream() {
  if (upstreamWs) {
    try { upstreamWs.terminate(); } catch { /* noop */ }
    upstreamWs = null;
  }
  upstreamMode = 'binance';
  const streams = DEFAULT_SYMBOLS.flatMap((s) => {
    const compact = s.replace('/', '').toLowerCase();
    return [`${compact}@ticker`, `${compact}@aggTrade`];
  }).join('/');

  const reverseMap = new Map<string, string>(
    DEFAULT_SYMBOLS.map((s) => [s.replace('/', '').toUpperCase(), s])
  );

  const ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
  upstreamWs = ws;

  const openTimeout = setTimeout(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      ws.terminate();
      connectCoinbaseUpstream();
    }
  }, 5500);

  ws.on('open', () => {
    clearTimeout(openTimeout);
    stopFallbackFeed();
    activeDataSource = 'binance-ws';
    activeExchangeLabel = 'Binance WS';
    broadcastAll({
      type: 'status',
      connected: true,
      source: 'binance-ws',
      exchange: 'Binance WS',
      message: 'Connected to live Binance WebSocket tick stream.',
    });
  });

  ws.on('message', (raw) => {
    try {
      const packet = JSON.parse(raw.toString());
      const data = packet?.data;
      if (!data?.s) return;
      const symbol = reverseMap.get(data.s);
      if (!symbol) return;

      const now = Date.now();
      lastUpstreamTickTs = now;

      if (data.e === '24hrTicker') {
        const price = Number(data.c);
        if (!Number.isFinite(price)) return;
        const ticker: TickerUpdate = {
          symbol,
          price,
          change24h: Number(data.P) || 0,
          high24h: Number(data.h) || price,
          low24h: Number(data.l) || price,
          volume24h: Number(data.v) || 0,
          bid: Number(data.b) || price,
          ask: Number(data.a) || price,
          timestamp: now,
          source: 'binance-ws',
        };
        broadcastTickForSymbol(symbol, ticker);
      } else if (data.e === 'aggTrade') {
        const price = Number(data.p);
        const qty = Number(data.q) || 0;
        if (!Number.isFinite(price)) return;
        const prev = tickerState.get(symbol);
        const ticker: TickerUpdate = {
          symbol,
          price,
          change24h: prev?.change24h ?? 0,
          high24h: Math.max(prev?.high24h ?? price, price),
          low24h: Math.min(prev?.low24h ?? price, price),
          volume24h: (prev?.volume24h ?? 0) + qty,
          bid: prev?.bid ?? price,
          ask: prev?.ask ?? price,
          timestamp: now,
          source: 'binance-ws',
        };
        const trade: TradePrint = {
          id: String(data.a ?? `${now}-${symbol}`),
          symbol,
          price,
          quantity: qty,
          side: data.m ? 'sell' : 'buy',
          timestamp: now,
        };
        mergeTickIntoCachedCandles(symbol, price, qty, now);
        broadcastTickForSymbol(symbol, ticker, trade);
      }
    } catch {
      // ignore malformed frame
    }
  });

  ws.on('error', () => {
    clearTimeout(openTimeout);
  });

  ws.on('close', () => {
    clearTimeout(openTimeout);
    if (upstreamMode === 'binance') {
      connectCoinbaseUpstream();
    }
  });
}

// =========================================================================
// REST API Endpoints
// =========================================================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    exchange: activeExchangeLabel,
    source: activeDataSource,
    connectedClients: clients.size,
    symbols: DEFAULT_SYMBOLS,
  });
});

app.get('/api/market-data', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.query.symbol);
    const timeframe = sanitizeTimeframe(req.query.timeframe);
    const limit = sanitizeLimit(req.query.limit, 300);
    const entry = await fetchOHLCVWithFallback(symbol, timeframe, limit);
    const signal = generateQuantSignal(symbol, timeframe, entry.candles, entry.source);

    res.json({
      success: true,
      symbol,
      timeframe,
      source: entry.source,
      exchange: entry.exchange,
      data: entry.candles,
      ticker: tickerState.get(symbol) ?? null,
      signal,
    });
  } catch (err) {
    console.error('Error fetching market data:', err);
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

app.get('/api/backtest', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.query.symbol);
    const timeframe = sanitizeTimeframe(req.query.timeframe);
    const limit = sanitizeLimit(req.query.limit, 300);
    const entry = await fetchOHLCVWithFallback(symbol, timeframe, limit);
    const result = runBacktest(entry.candles, DEFAULT_BACKTEST_PARAMS, timeframe);

    res.json({
      success: true,
      symbol,
      timeframe,
      source: entry.source,
      result,
    });
  } catch (err) {
    console.error('Backtest error:', err);
    res.status(500).json({ success: false, error: (err as Error).message });
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const symbol = sanitizeSymbol(req.body?.symbol ?? req.query.symbol);
    const timeframe = sanitizeTimeframe(req.body?.timeframe ?? req.query.timeframe);

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        success: false,
        error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings → Secrets to run AI market synthesis.',
      });
    }

    const entry = await fetchOHLCVWithFallback(symbol, timeframe, 200);
    const candles = entry.candles;
    const snap = getLatestIndicatorSnapshot(candles);
    const quantSignal = generateQuantSignal(symbol, timeframe, candles, entry.source);
    if (!snap || !quantSignal) {
      return res.status(400).json({ success: false, error: 'Insufficient market candles for analysis.' });
    }

    const recentSlice = candles.slice(-24);
    const recentHigh = Math.max(...recentSlice.map((c) => c.high));
    const recentLow = Math.min(...recentSlice.map((c) => c.low));

    const prompt = [
      `Analyze ${symbol} on the ${timeframe} timeframe using these live quantitative telemetry inputs:`,
      `- Current Price: ${snap.price}`,
      `- 24-Bar Range: High ${recentHigh} / Low ${recentLow}`,
      `- RSI (14): ${snap.rsi14.toFixed(2)} | StochRSI K: ${snap.stochRsiK.toFixed(1)}`,
      `- MACD (12,26,9): ${snap.macd.toFixed(4)} | Signal: ${snap.macdSignal.toFixed(4)} | Histogram: ${snap.macdHistogram.toFixed(4)}`,
      `- EMA(9): ${snap.ema9.toFixed(4)} | EMA(21): ${snap.ema21.toFixed(4)} | EMA(50): ${snap.ema50.toFixed(4)}`,
      `- ATR (14): ${snap.atr14.toFixed(4)} | ADX (14): ${snap.adx14.toFixed(1)}`,
      `- Bollinger Bands (20,2): Upper ${snap.bbUpper.toFixed(4)} | Mid ${snap.bbMiddle.toFixed(4)} | Lower ${snap.bbLower.toFixed(4)} | Pos ${(snap.bbPosition * 100).toFixed(0)}%`,
      `- Rolling VWAP (24): ${snap.vwap.toFixed(4)} | Volume Ratio: ${snap.volumeRatio.toFixed(2)}x`,
      `- Deterministic Quant Engine Baseline: ${quantSignal.direction} (Score ${quantSignal.score}/100, Confidence ${quantSignal.confidence}%)`,
      '',
      'Provide a rigorous, concise institutional trading thesis, volatility-adjusted entry/TP/SL maintaining at least 1:2 risk-reward, 2 realistic support and resistance levels, 2-3 catalysts, and 2-3 key invalidation risks.',
    ].join('\n');

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a senior quantitative strategist and systematic crypto risk analyst. Produce strictly valid JSON matching the requested schema. Ground all price levels in the supplied market prices and ATR volatility. Never claim guaranteed profits.',
      input: prompt,
      store: false,
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            signal: { type: 'string', enum: ['BUY', 'SELL', 'NEUTRAL'] },
            entry: { type: 'number' },
            takeProfit: { type: 'number' },
            stopLoss: { type: 'number' },
            confidencePct: { type: 'number' },
            marketRegime: { type: 'string' },
            supportLevels: { type: 'array', items: { type: 'number' } },
            resistanceLevels: { type: 'array', items: { type: 'number' } },
            catalysts: { type: 'array', items: { type: 'string' } },
            risks: { type: 'array', items: { type: 'string' } },
            rationale: { type: 'string' },
          },
          required: [
            'signal',
            'entry',
            'takeProfit',
            'stopLoss',
            'confidencePct',
            'marketRegime',
            'supportLevels',
            'resistanceLevels',
            'catalysts',
            'risks',
            'rationale',
          ],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      return res.status(502).json({ success: false, error: 'AI engine returned an empty response.' });
    }

    const parsed = JSON.parse(text);
    const entryPrice = Number(parsed.entry) || snap.price;
    const tp = Number(parsed.takeProfit) || quantSignal.takeProfit;
    const sl = Number(parsed.stopLoss) || quantSignal.stopLoss;
    const risk = Math.abs(entryPrice - sl);
    const reward = Math.abs(tp - entryPrice);
    const rr = risk > 0 ? Number((reward / risk).toFixed(2)) : quantSignal.riskReward;

    const analysis: AISignalAnalysis = {
      symbol,
      timeframe,
      signal: parsed.signal === 'BUY' || parsed.signal === 'SELL' ? parsed.signal : 'NEUTRAL',
      entry: entryPrice,
      takeProfit: tp,
      stopLoss: sl,
      confidencePct: Math.max(0, Math.min(100, Math.round(Number(parsed.confidencePct) || 55))),
      riskReward: rr,
      marketRegime: String(parsed.marketRegime || 'Transitional'),
      keyLevels: {
        support: Array.isArray(parsed.supportLevels) ? parsed.supportLevels.map(Number).filter(Number.isFinite).slice(0, 3) : [],
        resistance: Array.isArray(parsed.resistanceLevels) ? parsed.resistanceLevels.map(Number).filter(Number.isFinite).slice(0, 3) : [],
      },
      catalysts: Array.isArray(parsed.catalysts) ? parsed.catalysts.map(String).slice(0, 4) : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks.map(String).slice(0, 4) : [],
      rationale: String(parsed.rationale || ''),
      model: 'gemini-helium',
      generatedAt: Date.now(),
    };

    res.json({ success: true, analysis });
  } catch (err) {
    console.error('AI analysis error:', err);
    res.status(500).json({ success: false, error: (err as Error).message || 'AI synthesis failed.' });
  }
});

// =========================================================================
// SEO, Crawler, and AI Discovery Endpoints (GEO / LLMs.txt / Sitemap)
// =========================================================================

app.get('/robots.txt', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  res.type('text/plain').send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      '',
      '# AI Search & Answer Engine Crawlers',
      'User-agent: GPTBot',
      'Allow: /',
      'User-agent: OAI-SearchBot',
      'Allow: /',
      'User-agent: ClaudeBot',
      'Allow: /',
      'User-agent: PerplexityBot',
      'Allow: /',
      'User-agent: Google-Extended',
      'Allow: /',
      'User-agent: Applebot-Extended',
      'Allow: /',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      `# LLM discovery manifest: ${baseUrl}/llms.txt`,
    ].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  const lastMod = new Date().toISOString().split('T')[0];
  const pages = [
    { loc: `${baseUrl}/`, priority: '1.0', changefreq: 'always' },
    { loc: `${baseUrl}/?view=backtest`, priority: '0.9', changefreq: 'daily' },
    { loc: `${baseUrl}/?view=architecture`, priority: '0.8', changefreq: 'weekly' },
    ...DEFAULT_SYMBOLS.slice(0, 5).map((s) => ({
      loc: `${baseUrl}/?symbol=${encodeURIComponent(s)}`,
      priority: '0.8',
      changefreq: 'hourly',
    })),
  ];

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map(
      (p) =>
        `  <url><loc>${escapeXml(p.loc)}</loc><lastmod>${lastMod}</lastmod><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`
    ),
    '</urlset>',
  ].join('\n');

  res.type('application/xml').send(xml);
});

app.get('/llms.txt', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  res.type('text/plain').send(
    [
      '# QuantDash AI',
      '',
      '> Real-time cryptocurrency trading terminal, WebSocket tick-stream signal engine, and interactive strategy backtesting dashboard with AI-assisted market synthesis.',
      '',
      '## Key Capabilities',
      '- Real-Time WebSocket Streaming: Low-latency tick-by-tick market data, trade tape, and live OHLCV candle updates for BTC/USDT, ETH/USDT, SOL/USDT, BNB/USDT, XRP/USDT, ADA/USDT, AVAX/USDT, LINK/USDT, and DOGE/USDT.',
      '- Instant Quantitative Signal Engine: Sub-millisecond multi-factor scoring combining ADX-weighted EMA alignment, MACD impulse, RSI/StochRSI, Bollinger Band positioning, and rolling VWAP institutional flow.',
      '- Interactive Backtesting Dashboard: Historical simulation with Total Return, Buy & Hold benchmark alpha, Win Rate, Maximum Drawdown, Sharpe & Sortino ratios, Profit Factor, Expectancy (R), underwater drawdown curve, return histogram, and CSV-exportable trade ledger.',
      '- Risk & Position Sizing Calculator: Instant ATR-adjusted stop-loss, take-profit, risk/reward ratio, and dollar-risk unit sizing.',
      '- AI Market Synthesis: On-demand structured trade thesis and invalidation plan powered by Gemini.',
      '',
      '## Pages & Resources',
      `- [Trading Terminal](${baseUrl}/): Live WebSocket candlestick & area chart, indicator overlays (EMA 9/21/50, Bollinger Bands, VWAP, RSI, MACD), live signal panel, and position size calculator.`,
      `- [Backtesting Dashboard](${baseUrl}/?view=backtest): Historical performance curves, drawdown metrics, parameter tuning, and trade-by-trade execution ledger.`,
      `- [System Architecture](${baseUrl}/?view=architecture): Technical architecture documentation, WebSocket protocol, and quantitative formulas.`,
      `- [Full LLM Reference](${baseUrl}/llms-full.txt): Detailed technical specifications, indicators, backtest math, and FAQ.`,
      `- [Sitemap](${baseUrl}/sitemap.xml)`,
    ].join('\n')
  );
});

app.get('/llms-full.txt', (req, res) => {
  const baseUrl = resolveBaseUrl(req);
  res.type('text/plain').send(
    [
      '# QuantDash AI — Full Technical & Product Specification',
      '',
      `Canonical URL: ${baseUrl}/`,
      'Category: Quantitative Finance, Cryptocurrency Analytics, Algorithmic Trading, Backtesting Software',
      'Supported Pairs: ' + DEFAULT_SYMBOLS.join(', '),
      'Supported Timeframes: ' + SUPPORTED_TIMEFRAMES.join(', '),
      '',
      '## 1. Real-Time WebSocket Architecture',
      'QuantDash AI replaces REST polling with a full-duplex WebSocket server mounted at `/ws/market`.',
      'The backend connects to Binance public WebSocket streams (`@ticker` and `@aggTrade`) with automatic failover to Coinbase Exchange WebSocket feeds and clearly labeled fallback streaming when upstream exchanges are restricted.',
      'Incoming tick updates mutate live OHLCV candles in memory and trigger instant quantitative signal recalculation.',
      '',
      '## 2. Quantitative Signal Engine',
      'Each live tick evaluates five weighted technical factors:',
      '1. EMA Alignment (9 / 21 / 50 EMA trend spread)',
      '2. MACD Impulse (12 / 26 / 9 normalized histogram and signal crossover)',
      '3. RSI (14, Wilder smoothed) & Stochastic RSI mean reversion',
      '4. Bollinger Bands (20, 2σ) normalized band position',
      '5. Rolling VWAP (24) & Volume Ratio confirmation',
      'Factor weights adapt dynamically to market regime using ADX (14): trending regimes emphasize EMA & MACD; range-bound regimes emphasize RSI & Bollinger positioning.',
      '',
      '## 3. Backtesting Engine & Metrics',
      'Supported strategies: Quant Multi-Factor, EMA Trend Cross, RSI Mean Reversion, and Bollinger Squeeze Breakout.',
      'Execution model enforces fee and slippage deductions per side, conservative intra-bar stop-loss-before-take-profit priority, optional short selling, and maximum holding bar limits.',
      'Metrics computed: Total Return %, Net P&L, Benchmark Buy & Hold Return %, Alpha %, Win Rate %, Maximum Drawdown % / $ / Duration, Annualized Sharpe Ratio, Sortino Ratio, Profit Factor, Expectancy ($ and R-multiple), Max Consecutive Wins/Losses, Total Fees Paid, and Market Exposure %.',
      '',
      '## 4. Frequently Asked Questions',
      'Q: How does QuantDash AI achieve real-time signal updates?',
      'A: By streaming live trade and ticker events over WebSockets instead of REST polling, recomputing technical indicators and multi-factor scores incrementally on every incoming tick.',
      'Q: Which performance metrics are calculated in the Backtesting Dashboard?',
      'A: Total Return, Net P&L, Alpha vs. Buy & Hold, Win Rate, Maximum Drawdown (percentage, dollar, and duration), Profit Factor, Sharpe Ratio, Sortino Ratio, Expectancy, Avg Win/Loss, and fees paid.',
      'Q: Are trading signals financial advice?',
      'A: No. QuantDash AI is an analytical and educational research terminal. All backtest results are simulated on historical data and do not guarantee future performance.',
    ].join('\n')
  );
});

// =========================================================================
// Server Boot + Static & Vite Integration + SEO HTML Injection
// =========================================================================

async function startServer() {
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/market' });

  wss.on('connection', (ws) => {
    const sub: ClientSub = {
      ws,
      symbol: 'BTC/USDT',
      timeframe: '1h',
      lastSignalBroadcast: 0,
    };
    clients.set(ws, sub);

    // Send initial connection status and full watchlist immediately
    sendJson(ws, {
      type: 'status',
      connected: true,
      source: activeDataSource,
      exchange: activeExchangeLabel,
      message: `Connected to ${activeExchangeLabel}.`,
    });
    sendJson(ws, {
      type: 'watchlist',
      tickers: Object.fromEntries(tickerState.entries()),
    });

    const pushSubscriptionSnapshot = async () => {
      try {
        const entry = await fetchOHLCVWithFallback(sub.symbol, sub.timeframe, 300);
        const signal = generateQuantSignal(sub.symbol, sub.timeframe, entry.candles, entry.source);
        sendJson(ws, {
          type: 'snapshot',
          symbol: sub.symbol,
          timeframe: sub.timeframe,
          candles: entry.candles,
          ticker: tickerState.get(sub.symbol),
          signal: signal ?? undefined,
          source: entry.source,
          exchange: entry.exchange,
        });
      } catch (err) {
        sendJson(ws, { type: 'error', message: (err as Error).message });
      }
    };

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as WsClientMessage;
        if (msg.type === 'ping') {
          sendJson(ws, { type: 'pong', clientTs: msg.clientTs, serverTs: Date.now() });
          return;
        }
        if (msg.type === 'subscribe') {
          sub.symbol = sanitizeSymbol(msg.symbol);
          sub.timeframe = sanitizeTimeframe(msg.timeframe);
          sub.lastSignalBroadcast = 0;
          void pushSubscriptionSnapshot();
          return;
        }
        if (msg.type === 'subscribe_watchlist') {
          sendJson(ws, {
            type: 'watchlist',
            tickers: Object.fromEntries(tickerState.entries()),
          });
        }
      } catch {
        // ignore invalid client frame
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });

  // Mount Vite middleware in dev or static dist in prod
  const injectSeoMeta = (html: string, req: express.Request): string => {
    const baseUrl = resolveBaseUrl(req);
    const safeBase = escapeHtmlAttr(baseUrl);
    const ogImg = escapeHtmlAttr(`${baseUrl}/og-image.jpg`);
    const rawMonetag = process.env.MONETAG_VERIFICATION?.trim() ?? '';
    const monetagMeta = /^[a-zA-Z0-9_-]{8,128}$/.test(rawMonetag)
      ? `<meta name="monetag" content="${escapeHtmlAttr(rawMonetag)}" />`
      : '';
    return html
      .replace(/__CANONICAL_URL__/g, `${safeBase}/`)
      .replace(/__OG_IMAGE_URL__/g, ogImg)
      .replace(/<!--\s*__MONETAG_META__\s*-->/g, monetagMeta);
  };

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/ws')) return next();
      try {
        const templatePath = path.resolve(process.cwd(), 'index.html');
        let html = fs.readFileSync(templatePath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        html = injectSeoMeta(html, req);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/ws')) {
        return res.status(404).json({ error: 'Not found' });
      }
      const indexPath = path.join(distPath, 'index.html');
      const raw = fs.readFileSync(indexPath, 'utf-8');
      res.status(200).set({ 'Content-Type': 'text/html' }).end(injectSeoMeta(raw, req));
    });
  }

  // Heartbeat keepalive to close dead browser sockets cleanly
  setInterval(() => {
    for (const ws of clients.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }, 30_000);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`QuantDash AI server & WebSocket hub running on http://0.0.0.0:${PORT}`);
    // Start upstream real-time market feed
    connectBinanceUpstream();
  });
}

startServer();
