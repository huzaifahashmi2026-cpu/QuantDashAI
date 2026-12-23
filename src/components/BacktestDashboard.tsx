import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { Download, RefreshCw, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { BacktestParams, Candle, StrategyId, Timeframe } from '../types/market';
import { DEFAULT_BACKTEST_PARAMS, STRATEGY_META, runBacktest } from '../utils/backtester';
import {
  csvEscape,
  formatCurrency,
  formatDateTime,
  formatPercent,
  formatPrice,
  formatTimestamp,
} from '../utils/format';
import { InfoTip } from './InfoTip';
import { MonetagAdSlot } from './MonetagAdSlot';

interface BacktestDashboardProps {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  onSelectTimeframe: (tf: Timeframe) => void;
  onConfigureAds?: () => void;
}

type TradeFilter = 'all' | 'win' | 'loss' | 'long' | 'short';
type SortKey = 'id' | 'entryTime' | 'netPnl' | 'returnPct' | 'rMultiple' | 'barsHeld';

export function BacktestDashboard({
  symbol,
  timeframe,
  candles,
  onSelectTimeframe,
  onConfigureAds,
}: BacktestDashboardProps) {
  const [params, setParams] = useState<BacktestParams>(DEFAULT_BACKTEST_PARAMS);
  const [showControls, setShowControls] = useState(false);
  const [tradeFilter, setTradeFilter] = useState<TradeFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('id');
  const [sortDesc, setSortDesc] = useState(true);
  const [snapshotCandles, setSnapshotCandles] = useState<Candle[]>(() => candles);
  const lastKeyRef = useRef(`${symbol}:${timeframe}`);

  // Freeze candle snapshot per (symbol, timeframe) so high-frequency WebSocket ticks
  // do not cause Recharts flicker or constant metric recalculation.
  useEffect(() => {
    const key = `${symbol}:${timeframe}`;
    if (key !== lastKeyRef.current) {
      lastKeyRef.current = key;
      setSnapshotCandles(candles);
    } else if (snapshotCandles.length < 35 && candles.length >= 35) {
      setSnapshotCandles(candles);
    }
  }, [symbol, timeframe, candles, snapshotCandles.length]);

  const result = useMemo(
    () => runBacktest(snapshotCandles, params, timeframe),
    [snapshotCandles, params, timeframe]
  );
  const { metrics, equityCurve, trades, returnHistogram } = result;

  const chartSeries = useMemo(
    () =>
      equityCurve.map((pt) => ({
        ...pt,
        label: formatTimestamp(pt.time, timeframe),
      })),
    [equityCurve, timeframe]
  );

  const filteredTrades = useMemo(() => {
    const list = trades.filter((t) => {
      if (tradeFilter === 'win') return t.netPnl > 0;
      if (tradeFilter === 'loss') return t.netPnl <= 0;
      if (tradeFilter === 'long') return t.direction === 'LONG';
      if (tradeFilter === 'short') return t.direction === 'SHORT';
      return true;
    });
    return [...list].sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      return sortDesc ? -diff : diff;
    });
  }, [trades, tradeFilter, sortKey, sortDesc]);

  const updateParam = <K extends keyof BacktestParams>(key: K, value: BacktestParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleStrategySelect = (strategy: StrategyId) => {
    setParams((prev) => ({
      ...prev,
      strategy,
      ...STRATEGY_META[strategy].defaults,
    }));
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((v) => !v);
    else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const handleExportCsv = () => {
    if (trades.length === 0) return;
    const headers = [
      'ID',
      'Symbol',
      'Timeframe',
      'Strategy',
      'Direction',
      'Entry Time',
      'Exit Time',
      'Entry Price',
      'Exit Price',
      'Quantity',
      'Notional',
      'Gross PnL',
      'Fees',
      'Net PnL',
      'Return %',
      'R-Multiple',
      'Bars Held',
      'Exit Reason',
    ];
    const rows = trades.map((t) =>
      [
        t.id,
        symbol,
        timeframe,
        params.strategy,
        t.direction,
        new Date(t.entryTime).toISOString(),
        new Date(t.exitTime).toISOString(),
        t.entryPrice.toFixed(6),
        t.exitPrice.toFixed(6),
        t.quantity.toFixed(6),
        t.notional.toFixed(2),
        t.grossPnl.toFixed(2),
        t.fees.toFixed(2),
        t.netPnl.toFixed(2),
        t.returnPct.toFixed(2),
        t.rMultiple.toFixed(2),
        t.barsHeld,
        t.exitReason,
      ]
        .map(csvEscape)
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quantdash-backtest-${symbol.replace('/', '-')}-${timeframe}-${params.strategy}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const returnPositive = metrics.totalReturnPct >= 0;
  const alphaPositive = metrics.alphaPct >= 0;

  return (
    <main className="flex-1 overflow-y-auto bg-qd-bg">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Heading & Toolbar */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-qd-border pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-qd-text">
              Strategy Backtesting Dashboard
            </h1>
            <p className="text-sm text-qd-muted mt-1">
              {symbol} · {timeframe} · {snapshotCandles.length} bars · Fee {params.feePct}% / side · Slippage {params.slippagePct}%
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframe quick selector */}
            <div className="flex items-center p-1 bg-qd-surface border border-qd-border rounded-md">
              {(['15m', '1h', '4h', '1d'] as Timeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onSelectTimeframe(tf)}
                  className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                    timeframe === tf ? 'bg-qd-elevated text-qd-text' : 'text-qd-muted hover:text-qd-text'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSnapshotCandles(candles)}
              className="px-3 py-2 text-xs font-medium text-qd-text bg-qd-surface hover:bg-qd-elevated border border-qd-border rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw size={13} aria-hidden="true" />
              Sync Live
            </button>
            <button
              type="button"
              onClick={() => setShowControls((v) => !v)}
              className="px-3 py-2 text-xs font-medium text-qd-text bg-qd-surface hover:bg-qd-elevated border border-qd-border rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              {showControls ? 'Hide Parameters' : 'Tune Parameters'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={trades.length === 0}
              className="px-3 py-2 text-xs font-medium text-white bg-qd-accent hover:opacity-90 disabled:opacity-40 rounded-md flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download size={14} aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Strategy Selector Tabs */}
        <div role="tablist" aria-label="Backtest strategy preset" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(Object.keys(STRATEGY_META) as StrategyId[]).map((id) => {
            const meta = STRATEGY_META[id];
            const active = params.strategy === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleStrategySelect(id)}
                className={`p-3.5 text-left rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'bg-qd-elevated border-qd-accent text-qd-text'
                    : 'bg-qd-surface border-qd-border text-qd-muted hover:text-qd-text hover:bg-qd-elevated/60'
                }`}
              >
                <div className="text-sm font-semibold text-qd-text">{meta.name}</div>
                <p className="text-xs text-qd-muted mt-1 leading-relaxed">{meta.description}</p>
              </button>
            );
          })}
        </div>

        {/* Tunable Parameter Panel */}
        {showControls && (
          <section
            aria-label="Backtest parameter configuration"
            className="p-4 sm:p-5 bg-qd-surface border border-qd-border rounded-md space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-qd-text">Simulation Parameters</h2>
              <button
                type="button"
                onClick={() => setParams({ ...DEFAULT_BACKTEST_PARAMS, strategy: params.strategy })}
                className="text-xs text-qd-muted hover:text-qd-text flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={13} aria-hidden="true" />
                Reset defaults
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div>
                <label htmlFor="bt-capital" className="block text-[11px] text-qd-muted mb-1">
                  Initial Capital ($)
                </label>
                <input
                  id="bt-capital"
                  type="number"
                  min={100}
                  step={500}
                  value={params.initialCapital}
                  onChange={(e) => updateParam('initialCapital', Number(e.target.value) || 1000)}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>

              <div>
                <label htmlFor="bt-size" className="block text-[11px] text-qd-muted mb-1">
                  Position Size (%)
                </label>
                <input
                  id="bt-size"
                  type="number"
                  min={5}
                  max={100}
                  step={5}
                  value={params.positionSizePct}
                  onChange={(e) => updateParam('positionSizePct', Number(e.target.value) || 25)}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>

              <div>
                <label htmlFor="bt-tp" className="block text-[11px] text-qd-muted mb-1">
                  Take Profit (× ATR)
                </label>
                <input
                  id="bt-tp"
                  type="number"
                  min={0.5}
                  max={10}
                  step={0.1}
                  value={params.tpAtrMultiplier}
                  onChange={(e) => updateParam('tpAtrMultiplier', Math.max(0.5, Number(e.target.value) || 2))}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>

              <div>
                <label htmlFor="bt-sl" className="block text-[11px] text-qd-muted mb-1">
                  Stop Loss (× ATR)
                </label>
                <input
                  id="bt-sl"
                  type="number"
                  min={0.3}
                  max={6}
                  step={0.1}
                  value={params.slAtrMultiplier}
                  onChange={(e) => updateParam('slAtrMultiplier', Math.max(0.3, Number(e.target.value) || 1))}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>

              <div>
                <label htmlFor="bt-fee" className="block text-[11px] text-qd-muted mb-1">
                  Fee / Side (%)
                </label>
                <input
                  id="bt-fee"
                  type="number"
                  min={0}
                  max={2}
                  step={0.01}
                  value={params.feePct}
                  onChange={(e) => updateParam('feePct', Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>

              <div>
                <label htmlFor="bt-maxbars" className="block text-[11px] text-qd-muted mb-1">
                  Max Hold Bars
                </label>
                <input
                  id="bt-maxbars"
                  type="number"
                  min={4}
                  max={200}
                  step={4}
                  value={params.maxHoldingBars}
                  onChange={(e) => updateParam('maxHoldingBars', Math.max(4, Number(e.target.value) || 48))}
                  className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 border-t border-qd-border-subtle text-xs">
              <label className="inline-flex items-center gap-2 text-qd-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={params.allowShorts}
                  onChange={(e) => updateParam('allowShorts', e.target.checked)}
                  className="accent-blue-500 rounded"
                />
                Allow Short Positions
              </label>

              {params.strategy === 'quant-multifactor' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="bt-threshold" className="text-qd-muted">
                    Signal Threshold
                  </label>
                  <input
                    id="bt-threshold"
                    type="range"
                    min={8}
                    max={45}
                    value={params.minScoreThreshold}
                    onChange={(e) => updateParam('minScoreThreshold', Number(e.target.value))}
                    className="accent-blue-500 w-28"
                  />
                  <span className="font-mono tabular-nums text-qd-text w-8">±{params.minScoreThreshold}</span>
                </div>
              )}

              {params.strategy === 'ema-cross' && (
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-qd-muted">
                    Fast EMA
                    <input
                      type="number"
                      min={3}
                      max={30}
                      value={params.fastEmaPeriod}
                      onChange={(e) => updateParam('fastEmaPeriod', Number(e.target.value) || 9)}
                      className="w-16 bg-qd-bg border border-qd-border rounded px-2 py-1 text-xs font-mono text-qd-text"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-qd-muted">
                    Slow EMA
                    <input
                      type="number"
                      min={8}
                      max={80}
                      value={params.slowEmaPeriod}
                      onChange={(e) => updateParam('slowEmaPeriod', Number(e.target.value) || 21)}
                      className="w-16 bg-qd-bg border border-qd-border rounded px-2 py-1 text-xs font-mono text-qd-text"
                    />
                  </label>
                </div>
              )}

              {params.strategy === 'rsi-reversion' && (
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-qd-muted">
                    Oversold
                    <input
                      type="number"
                      min={15}
                      max={45}
                      value={params.rsiOversold}
                      onChange={(e) => updateParam('rsiOversold', Number(e.target.value) || 35)}
                      className="w-16 bg-qd-bg border border-qd-border rounded px-2 py-1 text-xs font-mono text-qd-text"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-qd-muted">
                    Overbought
                    <input
                      type="number"
                      min={55}
                      max={85}
                      value={params.rsiOverbought}
                      onChange={(e) => updateParam('rsiOverbought', Number(e.target.value) || 65)}
                      className="w-16 bg-qd-bg border border-qd-border rounded px-2 py-1 text-xs font-mono text-qd-text"
                    />
                  </label>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Primary KPI Strip */}
        <section
          aria-label="Key performance metrics"
          className="grid grid-cols-2 lg:grid-cols-5 bg-qd-surface border border-qd-border rounded-md divide-y lg:divide-y-0 lg:divide-x divide-qd-border"
        >
          <div className="p-4">
            <div className="text-xs text-qd-muted inline-flex items-center gap-1">
              Total Return
              <InfoTip
                label="Total Return"
                text="Overall percentage gain or loss after fees and slippage from start to end of the test period."
              />
            </div>
            <div
              data-testid="bt-total-return"
              className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                returnPositive ? 'text-qd-bull' : 'text-qd-bear'
              }`}
            >
              {formatPercent(metrics.totalReturnPct)}
            </div>
            <div className="text-xs font-mono tabular-nums text-qd-muted mt-1">
              {formatCurrency(metrics.netPnl, true)} · Final {formatCurrency(metrics.finalEquity)}
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-qd-muted inline-flex items-center gap-1">
              Win Rate
              <InfoTip
                label="Win Rate"
                text="Percentage of closed trades that ended in profit after deducting trading fees."
              />
            </div>
            <div data-testid="bt-win-rate" className="text-2xl font-bold font-mono tabular-nums mt-1 text-qd-text">
              {metrics.winRatePct.toFixed(1)}%
            </div>
            <div className="text-xs font-mono tabular-nums text-qd-muted mt-1">
              {metrics.winningTrades}W / {metrics.losingTrades}L · {metrics.totalTrades} trades
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-qd-muted inline-flex items-center gap-1">
              Max Drawdown
              <InfoTip
                label="Maximum Drawdown"
                text="Biggest peak-to-valley drop in account value. Lower numbers mean smoother, lower-stress performance."
              />
            </div>
            <div data-testid="bt-max-drawdown" className="text-2xl font-bold font-mono tabular-nums mt-1 text-qd-bear">
              -{metrics.maxDrawdownPct.toFixed(2)}%
            </div>
            <div className="text-xs font-mono tabular-nums text-qd-muted mt-1">
              -{formatCurrency(metrics.maxDrawdownDollar)} · {metrics.maxDrawdownDurationBars} bars
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs text-qd-muted inline-flex items-center gap-1">
              Sharpe / Sortino
              <InfoTip
                label="Sharpe Ratio"
                text="Measures return earned per unit of risk/volatility. Above 1.0 is generally solid; negative means losses."
                align="right"
              />
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-qd-text">
              {metrics.sharpeRatio.toFixed(2)}
            </div>
            <div className="text-xs font-mono tabular-nums text-qd-muted mt-1">
              Sortino {metrics.sortinoRatio.toFixed(2)} · Alpha{' '}
              <span className={alphaPositive ? 'text-qd-bull' : 'text-qd-bear'}>
                {formatPercent(metrics.alphaPct, 2)}
              </span>
            </div>
          </div>

          <div className="p-4 col-span-2 lg:col-span-1">
            <div className="text-xs text-qd-muted inline-flex items-center gap-1">
              Profit Factor
              <InfoTip
                label="Profit Factor"
                text="Total gross profits divided by total gross losses. Above 1.0 means the strategy made more than it lost."
                align="right"
              />
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums mt-1 text-qd-text">
              {metrics.profitFactor.toFixed(2)}
            </div>
            <div className="text-xs font-mono tabular-nums text-qd-muted mt-1">
              Exp {formatCurrency(metrics.expectancyDollar, true)} ({metrics.expectancyR >= 0 ? '+' : ''}
              {metrics.expectancyR.toFixed(2)}R)
            </div>
          </div>
        </section>

        {/* Charts Row: Equity Curve + Buy & Hold */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <section className="xl:col-span-2 p-5 bg-qd-surface border border-qd-border rounded-md">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-semibold text-qd-text">Equity Curve vs. Buy &amp; Hold</h2>
                <p className="text-xs text-qd-muted mt-0.5">
                  Strategy ({formatPercent(metrics.totalReturnPct)}) vs Benchmark ({formatPercent(metrics.benchmarkReturnPct)})
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-qd-muted font-mono">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-qd-bull inline-block" /> Strategy
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-qd-dim inline-block" /> Buy &amp; Hold
                </span>
              </div>
            </div>
            <div className="h-[280px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={280} minWidth={0}>
                <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="btEquityGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--qd-chart-grid)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={36}
                  />
                  <YAxis
                    tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tickFormatter={(v) => `$${(v / 1000).toFixed(1)}k`}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--color-qd-surface)',
                      borderColor: 'var(--color-qd-border)',
                      color: 'var(--color-qd-text)',
                      borderRadius: '6px',
                      fontFamily: 'JetBrains Mono',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown, name: unknown) => [
                      formatCurrency(Number(val)),
                      name === 'equity' ? 'Strategy Equity' : 'Buy & Hold',
                    ]}
                  />
                  <ReferenceLine y={params.initialCapital} stroke="var(--qd-chart-ref)" strokeDasharray="3 3" />
                  <Area
                    type="monotone"
                    dataKey="benchmarkEquity"
                    stroke="var(--qd-chart-ema50)"
                    strokeWidth={1.4}
                    strokeDasharray="4 3"
                    fill="none"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="equity"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#btEquityGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Return Distribution */}
          <section className="p-5 bg-qd-surface border border-qd-border rounded-md">
            <h2 className="text-sm font-semibold text-qd-text">Trade Return Distribution</h2>
            <p className="text-xs text-qd-muted mt-0.5 mb-4">Net return buckets across closed trades</p>
            <div className="h-[280px] w-full min-w-0">
              {returnHistogram.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-qd-dim">
                  No trades triggered with current parameters.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={280} minWidth={0}>
                  <BarChart data={returnHistogram} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--qd-chart-grid)" />
                    <XAxis
                      dataKey="bucket"
                      tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--color-qd-surface)',
                        borderColor: 'var(--color-qd-border)',
                        color: 'var(--color-qd-text)',
                        borderRadius: '6px',
                        fontFamily: 'JetBrains Mono',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Trades" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                      {returnHistogram.map((entry, idx) => (
                        <Cell key={idx} fill={entry.isPositive ? '#10b981' : '#ef4444'} fillOpacity={0.85} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        </div>

        {/* Drawdown Curve + Risk Statistics */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <section className="xl:col-span-2 p-5 bg-qd-surface border border-qd-border rounded-md">
            <h2 className="text-sm font-semibold text-qd-text">Underwater Drawdown Curve</h2>
            <p className="text-xs text-qd-muted mt-0.5 mb-4">Peak-to-trough equity decline over time (%)</p>
            <div className="h-[200px] w-full min-w-0">
              <ResponsiveContainer width="100%" height={200} minWidth={0}>
                <AreaChart data={chartSeries} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="btDdGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#ef4444" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--qd-chart-grid)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={36}
                  />
                  <YAxis
                    tick={{ fill: 'var(--qd-chart-tick)', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    tickLine={false}
                    axisLine={false}
                    width={52}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--color-qd-surface)',
                      borderColor: 'var(--color-qd-border)',
                      color: 'var(--color-qd-text)',
                      borderRadius: '6px',
                      fontFamily: 'JetBrains Mono',
                      fontSize: '12px',
                    }}
                    formatter={(val: unknown) => [`${Number(val).toFixed(2)}%`, 'Drawdown']}
                  />
                  <Area
                    type="monotone"
                    dataKey="drawdownPct"
                    stroke="#ef4444"
                    strokeWidth={1.6}
                    fill="url(#btDdGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="p-5 bg-qd-surface border border-qd-border rounded-md">
            <h2 className="text-sm font-semibold text-qd-text mb-4">Risk &amp; Execution Breakdown</h2>
            <dl className="divide-y divide-qd-border-subtle text-xs font-mono tabular-nums">
              {[
                { label: 'Average Win', value: `${formatCurrency(metrics.avgWinDollar, true)} (${formatPercent(metrics.avgWinPct)})`, cls: 'text-qd-bull' },
                { label: 'Average Loss', value: `${formatCurrency(metrics.avgLossDollar, true)} (${formatPercent(metrics.avgLossPct)})`, cls: 'text-qd-bear' },
                { label: 'Max Consec. Wins', value: String(metrics.maxConsecutiveWins), cls: 'text-qd-text' },
                { label: 'Max Consec. Losses', value: String(metrics.maxConsecutiveLosses), cls: 'text-qd-text' },
                { label: 'Avg Bars Held', value: `${metrics.avgBarsHeld} bars`, cls: 'text-qd-text' },
                { label: 'Market Exposure', value: `${metrics.exposurePct.toFixed(1)}%`, cls: 'text-qd-text' },
                { label: 'Total Fees Paid', value: formatCurrency(metrics.totalFeesPaid), cls: 'text-qd-muted' },
              ].map((row) => (
                <div key={row.label} className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-qd-muted font-sans">{row.label}</dt>
                  <dd className={row.cls}>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {/* Clean Leaderboard Ad Placement */}
        <MonetagAdSlot placement="leaderboard" onConfigureClick={onConfigureAds} />

        {/* Trade Ledger Table */}
        <section className="bg-qd-surface border border-qd-border rounded-md overflow-hidden">
          <div className="px-5 py-3.5 border-b border-qd-border flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-qd-text">Trade Execution Ledger</h2>
              <p className="text-xs text-qd-muted mt-0.5">
                Showing {filteredTrades.length} of {trades.length} simulated trades
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-qd-bg border border-qd-border-subtle rounded-md">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'win', label: 'Wins' },
                  { id: 'loss', label: 'Losses' },
                  { id: 'long', label: 'Long' },
                  { id: 'short', label: 'Short' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTradeFilter(f.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tradeFilter === f.id ? 'bg-qd-elevated text-qd-text' : 'text-qd-muted hover:text-qd-text'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-qd-bg/80 border-b border-qd-border text-[11px] text-qd-dim">
                <tr>
                  <th className="py-2.5 px-4 font-medium">
                    <button type="button" onClick={() => handleSort('id')} className="hover:text-qd-text cursor-pointer">
                      # {sortKey === 'id' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium">Side</th>
                  <th className="py-2.5 px-3 font-medium">
                    <button type="button" onClick={() => handleSort('entryTime')} className="hover:text-qd-text cursor-pointer">
                      Entry Time {sortKey === 'entryTime' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry</th>
                  <th className="py-2.5 px-3 font-medium text-right">Exit</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => handleSort('netPnl')} className="hover:text-qd-text cursor-pointer">
                      Net P&amp;L {sortKey === 'netPnl' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => handleSort('returnPct')} className="hover:text-qd-text cursor-pointer">
                      Return {sortKey === 'returnPct' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => handleSort('rMultiple')} className="hover:text-qd-text cursor-pointer">
                      R {sortKey === 'rMultiple' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => handleSort('barsHeld')} className="hover:text-qd-text cursor-pointer">
                      Bars {sortKey === 'barsHeld' ? (sortDesc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">Exit Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-qd-border-subtle font-mono tabular-nums">
                {filteredTrades.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-qd-dim font-sans">
                      No trades match the current filter or parameter configuration.
                    </td>
                  </tr>
                ) : (
                  filteredTrades.map((t) => {
                    const win = t.netPnl > 0;
                    return (
                      <tr key={t.id} className="hover:bg-qd-elevated/50 transition-colors">
                        <td className="py-2.5 px-4 text-qd-dim">{t.id}</td>
                        <td className={`py-2.5 px-3 font-semibold ${t.direction === 'LONG' ? 'text-qd-bull' : 'text-qd-bear'}`}>
                          {t.direction}
                        </td>
                        <td className="py-2.5 px-3 text-qd-muted whitespace-nowrap">
                          {formatDateTime(t.entryTime)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-qd-text">
                          {formatPrice(t.entryPrice, t.entryPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-qd-text">
                          {formatPrice(t.exitPrice, t.entryPrice)}
                        </td>
                        <td className={`py-2.5 px-3 text-right font-medium ${win ? 'text-qd-bull' : 'text-qd-bear'}`}>
                          {formatCurrency(t.netPnl, true)}
                        </td>
                        <td className={`py-2.5 px-3 text-right ${win ? 'text-qd-bull' : 'text-qd-bear'}`}>
                          {formatPercent(t.returnPct)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-qd-muted">
                          {t.rMultiple >= 0 ? '+' : ''}
                          {t.rMultiple.toFixed(2)}R
                        </td>
                        <td className="py-2.5 px-3 text-right text-qd-muted">{t.barsHeld}</td>
                        <td className="py-2.5 px-4 text-right text-qd-muted">{t.exitReason}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
