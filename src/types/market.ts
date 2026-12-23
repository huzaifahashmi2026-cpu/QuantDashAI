export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type SignalDirection = 'BUY' | 'SELL' | 'NEUTRAL';

export type DataSource = 'binance-ws' | 'coinbase-ws' | 'kraken-ws' | 'exchange-rest' | 'demo-feed';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TickerUpdate {
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  bid: number;
  ask: number;
  timestamp: number;
  source: DataSource;
}

export interface IndicatorPoint {
  time: number;
  close: number;
  ema9: number | null;
  ema21: number | null;
  ema50: number | null;
  sma20: number | null;
  bbUpper: number | null;
  bbMiddle: number | null;
  bbLower: number | null;
  rsi14: number | null;
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  atr14: number | null;
  vwap: number | null;
  volumeRatio: number | null;
}

export interface IndicatorSnapshot {
  price: number;
  rsi14: number;
  macd: number;
  macdSignal: number;
  macdHistogram: number;
  atr14: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbPosition: number; // 0 = lower band, 1 = upper band
  ema9: number;
  ema21: number;
  ema50: number;
  adx14: number;
  stochRsiK: number;
  volumeRatio: number;
  vwap: number;
}

export interface SignalFactor {
  name: string;
  reading: string;
  bias: SignalDirection;
  score: number; // -100 to +100
  weight: number;
}

export interface QuantSignal {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  direction: SignalDirection;
  score: number; // -100 to +100 composite
  confidence: number; // 0 to 100
  entry: number;
  takeProfit: number;
  stopLoss: number;
  riskReward: number;
  rationale: string;
  factors: SignalFactor[];
  indicators: IndicatorSnapshot;
  timestamp: number;
  source: DataSource;
}

export interface AISignalAnalysis {
  symbol: string;
  timeframe: Timeframe;
  signal: SignalDirection;
  entry: number;
  takeProfit: number;
  stopLoss: number;
  confidencePct: number;
  riskReward: number;
  marketRegime: string;
  keyLevels: {
    support: number[];
    resistance: number[];
  };
  catalysts: string[];
  risks: string[];
  rationale: string;
  model: string;
  generatedAt: number;
}

export type StrategyId = 'quant-multifactor' | 'ema-cross' | 'rsi-reversion' | 'bb-breakout';

export interface BacktestParams {
  strategy: StrategyId;
  initialCapital: number;
  positionSizePct: number; // 1 to 100
  feePct: number; // e.g., 0.1 = 0.1% per side
  slippagePct: number; // e.g., 0.05 = 0.05% per side
  tpAtrMultiplier: number;
  slAtrMultiplier: number;
  rsiOversold: number;
  rsiOverbought: number;
  fastEmaPeriod: number;
  slowEmaPeriod: number;
  allowShorts: boolean;
  maxHoldingBars: number;
  minScoreThreshold: number;
}

export interface BacktestTrade {
  id: number;
  direction: 'LONG' | 'SHORT';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  notional: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  returnPct: number;
  rMultiple: number;
  barsHeld: number;
  exitReason: 'TP' | 'SL' | 'SIGNAL' | 'TIME' | 'EOD';
  signalScore: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
  benchmarkEquity: number;
  drawdownPct: number;
  tradeReturnPct?: number;
}

export interface BacktestMetrics {
  totalReturnPct: number;
  netPnl: number;
  finalEquity: number;
  benchmarkReturnPct: number;
  alphaPct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  maxDrawdownPct: number;
  maxDrawdownDollar: number;
  maxDrawdownDurationBars: number;
  sharpeRatio: number;
  sortinoRatio: number;
  profitFactor: number;
  expectancyDollar: number;
  expectancyR: number;
  avgWinDollar: number;
  avgLossDollar: number;
  avgWinPct: number;
  avgLossPct: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  avgBarsHeld: number;
  totalFeesPaid: number;
  exposurePct: number;
}

export interface BacktestResult {
  params: BacktestParams;
  metrics: BacktestMetrics;
  equityCurve: EquityPoint[];
  trades: BacktestTrade[];
  returnHistogram: Array<{ bucket: string; count: number; isPositive: boolean }>;
}

export interface TradePrint {
  id: string;
  symbol: string;
  price: number;
  quantity: number;
  side: 'buy' | 'sell';
  timestamp: number;
}

export interface WsClientMessage {
  type: 'subscribe' | 'subscribe_watchlist' | 'ping';
  symbol?: string;
  timeframe?: Timeframe;
  symbols?: string[];
  clientTs?: number;
}

export interface WsServerMessage {
  type:
    | 'snapshot'
    | 'candle'
    | 'tick'
    | 'trade'
    | 'watchlist'
    | 'signal'
    | 'status'
    | 'error'
    | 'pong';
  symbol?: string;
  timeframe?: Timeframe;
  candles?: Candle[];
  candle?: Candle;
  ticker?: TickerUpdate;
  trade?: TradePrint;
  tickers?: Record<string, TickerUpdate>;
  signal?: QuantSignal;
  source?: DataSource;
  connected?: boolean;
  exchange?: string;
  message?: string;
  serverTs?: number;
  clientTs?: number;
}

export const DEFAULT_SYMBOLS = [
  'BTC/USDT',
  'ETH/USDT',
  'SOL/USDT',
  'BNB/USDT',
  'XRP/USDT',
  'ADA/USDT',
  'AVAX/USDT',
  'LINK/USDT',
  'DOGE/USDT',
] as const;

export const SUPPORTED_TIMEFRAMES: Timeframe[] = ['15m', '1h', '4h', '1d'];
