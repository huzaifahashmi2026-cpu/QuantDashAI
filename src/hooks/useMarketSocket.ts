import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Candle,
  DataSource,
  QuantSignal,
  TickerUpdate,
  Timeframe,
  TradePrint,
  WsClientMessage,
  WsServerMessage,
} from '../types/market';
import { generateQuantSignal } from '../utils/signals';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface MarketSocketState {
  connectionState: ConnectionState;
  exchangeLabel: string;
  dataSource: DataSource;
  statusMessage: string;
  candles: Candle[];
  tickers: Record<string, TickerUpdate>;
  trades: TradePrint[];
  signal: QuantSignal | null;
  signalHistory: QuantSignal[];
  latencyMs: number | null;
  tickCount: number;
  lastFlash: 'up' | 'down' | null;
  loading: boolean;
  error: string | null;
  reconnect: () => void;
}

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

export function useMarketSocket(symbol: string, timeframe: Timeframe): MarketSocketState {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [exchangeLabel, setExchangeLabel] = useState('Connecting');
  const [dataSource, setDataSource] = useState<DataSource>('binance-ws');
  const [statusMessage, setStatusMessage] = useState('');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [tickers, setTickers] = useState<Record<string, TickerUpdate>>({});
  const [trades, setTrades] = useState<TradePrint[]>([]);
  const [signal, setSignal] = useState<QuantSignal | null>(null);
  const [signalHistory, setSignalHistory] = useState<QuantSignal[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [tickCount, setTickCount] = useState(0);
  const [lastFlash, setLastFlash] = useState<'up' | 'down' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const symbolRef = useRef(symbol);
  const timeframeRef = useRef(timeframe);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const prevPriceRef = useRef<number | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSignalIdRef = useRef<string | null>(null);
  const lastClientSignalCalcRef = useRef(0);

  symbolRef.current = symbol;
  timeframeRef.current = timeframe;

  const recordSignal = useCallback((next: QuantSignal) => {
    setSignal(next);
    if (lastSignalIdRef.current !== next.id) {
      const prevDir = lastSignalIdRef.current?.split('-').pop();
      lastSignalIdRef.current = next.id;
      if (prevDir !== next.direction || next.direction !== 'NEUTRAL') {
        setSignalHistory((prev) => {
          if (prev[0]?.id === next.id) return prev;
          return [next, ...prev].slice(0, 25);
        });
      }
    }
  }, []);

  const triggerFlash = useCallback((direction: 'up' | 'down') => {
    setLastFlash(direction);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setLastFlash(null), 650);
  }, []);

  const sendMessage = useCallback((msg: WsClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const connect = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/market`;
    setConnectionState(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptRef.current = 0;
      setConnectionState('connected');
      setError(null);
      sendMessage({
        type: 'subscribe',
        symbol: symbolRef.current,
        timeframe: timeframeRef.current,
      });
      sendMessage({ type: 'ping', clientTs: Date.now() });

      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', clientTs: Date.now() }));
        }
      }, 15_000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as WsServerMessage;

        switch (msg.type) {
          case 'pong': {
            if (typeof msg.clientTs === 'number') {
              setLatencyMs(Math.max(1, Math.round((Date.now() - msg.clientTs) / 2)));
            }
            break;
          }

          case 'status': {
            if (msg.exchange) setExchangeLabel(msg.exchange);
            if (msg.source) setDataSource(msg.source);
            if (msg.message) setStatusMessage(msg.message);
            break;
          }

          case 'watchlist': {
            if (msg.tickers) {
              setTickers((prev) => ({ ...prev, ...msg.tickers }));
            }
            break;
          }

          case 'snapshot': {
            if (msg.symbol !== symbolRef.current || msg.timeframe !== timeframeRef.current) return;
            if (msg.candles) {
              candlesRef.current = msg.candles;
              setCandles(msg.candles);
              const lastClose = msg.candles[msg.candles.length - 1]?.close;
              if (Number.isFinite(lastClose)) prevPriceRef.current = lastClose;
            }
            if (msg.ticker) {
              setTickers((prev) => ({ ...prev, [msg.symbol!]: msg.ticker! }));
            }
            if (msg.source) setDataSource(msg.source);
            if (msg.exchange) setExchangeLabel(msg.exchange);
            if (msg.signal) {
              recordSignal(msg.signal);
            } else if (msg.candles && msg.candles.length >= 30) {
              const localSig = generateQuantSignal(
                msg.symbol,
                msg.timeframe,
                msg.candles,
                msg.source ?? 'binance-ws'
              );
              if (localSig) recordSignal(localSig);
            }
            setLoading(false);
            setError(null);
            break;
          }

          case 'tick': {
            if (!msg.ticker) return;
            const t = msg.ticker;
            setTickers((prev) => ({ ...prev, [t.symbol]: t }));

            if (t.symbol === symbolRef.current) {
              setTickCount((c) => c + 1);
              setDataSource(t.source);
              if (prevPriceRef.current !== null && t.price !== prevPriceRef.current) {
                triggerFlash(t.price > prevPriceRef.current ? 'up' : 'down');
              }
              prevPriceRef.current = t.price;

              // Instant client-side candle update & signal recompute
              const list = candlesRef.current;
              if (list.length > 0) {
                const stepMs = TIMEFRAME_MS[timeframeRef.current] ?? 3_600_000;
                const bucket = Math.floor(t.timestamp / stepMs) * stepMs;
                const last = list[list.length - 1];
                const updated = list.slice();
                if (bucket > last.time) {
                  updated.push({
                    time: bucket,
                    open: t.price,
                    high: t.price,
                    low: t.price,
                    close: t.price,
                    volume: 0,
                  });
                  if (updated.length > 500) updated.shift();
                } else {
                  updated[updated.length - 1] = {
                    ...last,
                    close: t.price,
                    high: Math.max(last.high, t.price),
                    low: Math.min(last.low, t.price),
                  };
                }
                candlesRef.current = updated;
                setCandles(updated);

                const now = Date.now();
                if (updated.length >= 30 && now - lastClientSignalCalcRef.current >= 350) {
                  lastClientSignalCalcRef.current = now;
                  const nextSig = generateQuantSignal(
                    symbolRef.current,
                    timeframeRef.current,
                    updated,
                    t.source
                  );
                  if (nextSig) recordSignal(nextSig);
                }
              }
            }
            break;
          }

          case 'candle': {
            if (msg.symbol !== symbolRef.current || msg.timeframe !== timeframeRef.current || !msg.candle) {
              return;
            }
            const incoming = msg.candle;
            const list = candlesRef.current;
            if (list.length === 0) break;
            const last = list[list.length - 1];
            const updated = list.slice();
            if (incoming.time > last.time) {
              updated.push(incoming);
              if (updated.length > 500) updated.shift();
            } else if (incoming.time === last.time) {
              updated[updated.length - 1] = incoming;
            }
            candlesRef.current = updated;
            setCandles(updated);
            break;
          }

          case 'trade': {
            if (msg.symbol === symbolRef.current && msg.trade) {
              setTrades((prev) => [msg.trade!, ...prev].slice(0, 40));
            }
            break;
          }

          case 'signal': {
            if (msg.symbol === symbolRef.current && msg.timeframe === timeframeRef.current && msg.signal) {
              recordSignal(msg.signal);
            }
            break;
          }

          case 'error': {
            setError(msg.message ?? 'WebSocket stream error');
            setLoading(false);
            break;
          }
        }
      } catch {
        // ignore malformed frame
      }
    };

    ws.onerror = () => {
      setError('Stream connection interrupted. Retrying automatically…');
    };

    ws.onclose = () => {
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = null;
      }
      setConnectionState('reconnecting');
      const attempt = Math.min(reconnectAttemptRef.current + 1, 6);
      reconnectAttemptRef.current = attempt;
      const delay = Math.min(12_000, 800 * Math.pow(1.6, attempt));
      reconnectTimerRef.current = setTimeout(() => {
        connect();
      }, delay);
    };
  }, [recordSignal, sendMessage, triggerFlash]);

  // Initial mount connection (microtask defers past StrictMode instant unmount check)
  useEffect(() => {
    const startTimer = setTimeout(() => {
      connect();
    }, 0);
    return () => {
      clearTimeout(startTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  // Resubscribe instantaneously when symbol or timeframe changes
  useEffect(() => {
    setLoading(true);
    setTrades([]);
    prevPriceRef.current = null;
    lastSignalIdRef.current = null;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      sendMessage({ type: 'subscribe', symbol, timeframe });
    }
  }, [symbol, timeframe, sendMessage]);

  return {
    connectionState,
    exchangeLabel,
    dataSource,
    statusMessage,
    candles,
    tickers,
    trades,
    signal,
    signalHistory,
    latencyMs,
    tickCount,
    lastFlash,
    loading,
    error,
    reconnect: connect,
  };
}
