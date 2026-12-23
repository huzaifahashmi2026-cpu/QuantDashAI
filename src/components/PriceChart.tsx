import { type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, QuantSignal, Timeframe } from '../types/market';
import { computeIndicatorSeries } from '../utils/indicators';
import { formatCompactVolume, formatDateTime, formatPrice, formatTimestamp } from '../utils/format';

export type ChartMode = 'candles' | 'area';
export type SubPaneMode = 'rsi' | 'macd' | 'none';

interface PriceChartProps {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  signal: QuantSignal | null;
  loading?: boolean;
}

const VISIBLE_PRESETS = [60, 100, 160, 240] as const;

export function PriceChart({ symbol, timeframe, candles, signal, loading }: PriceChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 800, height: 420 });
  const [mode, setMode] = useState<ChartMode>('candles');
  const [visibleCount, setVisibleCount] = useState<number>(100);
  const [showEma, setShowEma] = useState(true);
  const [showBb, setShowBb] = useState(true);
  const [showVwap, setShowVwap] = useState(false);
  const [showTargets, setShowTargets] = useState(true);
  const [subPane, setSubPane] = useState<SubPaneMode>('rsi');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 120 && rect.height > 120) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const enriched = useMemo(() => {
    if (candles.length === 0) return [];
    const series = computeIndicatorSeries(candles);
    return candles.map((c, idx) => ({
      ...c,
      ind: series[idx],
    }));
  }, [candles]);

  const slice = useMemo(() => {
    if (enriched.length === 0) return [];
    return enriched.slice(-Math.min(visibleCount, enriched.length));
  }, [enriched, visibleCount]);

  const layout = useMemo(() => {
    const padLeft = 10;
    const padRight = 82;
    const padTop = 18;
    const padBottom = 26;
    const innerW = Math.max(120, size.width - padLeft - padRight);
    const totalInnerH = Math.max(160, size.height - padTop - padBottom);
    const subH = subPane === 'none' ? 0 : Math.min(115, Math.max(78, Math.floor(totalInnerH * 0.25)));
    const gapH = subPane === 'none' ? 0 : 18;
    const mainH = Math.max(110, totalInnerH - subH - gapH);
    const volH = Math.floor(mainH * 0.18);
    const subTop = padTop + mainH + gapH;

    return { padLeft, padRight, padTop, padBottom, innerW, mainH, volH, subTop, subH };
  }, [size.width, size.height, subPane]);

  const priceDomain = useMemo(() => {
    if (slice.length === 0) return { min: 0, max: 1 };
    let min = Infinity;
    let max = -Infinity;
    for (const bar of slice) {
      if (bar.low < min) min = bar.low;
      if (bar.high > max) max = bar.high;
      if (showBb && bar.ind.bbLower !== null && bar.ind.bbLower < min) min = bar.ind.bbLower;
      if (showBb && bar.ind.bbUpper !== null && bar.ind.bbUpper > max) max = bar.ind.bbUpper;
    }
    if (showTargets && signal && signal.direction !== 'NEUTRAL') {
      // Gently include targets only when reasonably close to current range
      const span = max - min || 1;
      if (Math.abs(signal.takeProfit - max) < span * 1.4 && signal.takeProfit > max) {
        max = signal.takeProfit;
      }
      if (Math.abs(signal.takeProfit - min) < span * 1.4 && signal.takeProfit < min) {
        min = signal.takeProfit;
      }
      if (Math.abs(signal.stopLoss - min) < span * 1.4 && signal.stopLoss < min) {
        min = signal.stopLoss;
      }
      if (Math.abs(signal.stopLoss - max) < span * 1.4 && signal.stopLoss > max) {
        max = signal.stopLoss;
      }
    }
    const pad = (max - min || max * 0.01 || 1) * 0.06;
    return { min: min - pad, max: max + pad };
  }, [slice, showBb, showTargets, signal]);

  const maxVol = useMemo(() => {
    let m = 0;
    for (const bar of slice) if (bar.volume > m) m = bar.volume;
    return m || 1;
  }, [slice]);

  const yForPrice = (p: number) => {
    const ratio = (p - priceDomain.min) / (priceDomain.max - priceDomain.min || 1);
    return layout.padTop + layout.mainH - ratio * layout.mainH;
  };

  const stepX = slice.length > 0 ? layout.innerW / slice.length : 1;
  const xForIndex = (i: number) => layout.padLeft + i * stepX + stepX / 2;

  const buildPath = (accessor: (idx: number) => number | null, yMap: (v: number) => number) => {
    let d = '';
    let started = false;
    for (let i = 0; i < slice.length; i++) {
      const val = accessor(i);
      if (val === null || !Number.isFinite(val)) {
        started = false;
        continue;
      }
      const x = xForIndex(i).toFixed(1);
      const y = yMap(val).toFixed(1);
      d += started ? ` L${x},${y}` : `M${x},${y}`;
      started = true;
    }
    return d;
  };

  const bbPolygonPath = (() => {
    if (!showBb || slice.length < 2) return '';
    const upperPts: string[] = [];
    const lowerPts: string[] = [];
    for (let i = 0; i < slice.length; i++) {
      const u = slice[i].ind.bbUpper;
      const l = slice[i].ind.bbLower;
      if (u === null || l === null) continue;
      const x = xForIndex(i).toFixed(1);
      upperPts.push(`${x},${yForPrice(u).toFixed(1)}`);
      lowerPts.unshift(`${x},${yForPrice(l).toFixed(1)}`);
    }
    if (upperPts.length < 2) return '';
    return `M${upperPts.join(' L')} L${lowerPts.join(' L')} Z`;
  })();

  const macdDomain = useMemo(() => {
    let maxAbs = 0;
    for (const bar of slice) {
      if (bar.ind.macdLine !== null) maxAbs = Math.max(maxAbs, Math.abs(bar.ind.macdLine));
      if (bar.ind.macdSignal !== null) maxAbs = Math.max(maxAbs, Math.abs(bar.ind.macdSignal));
      if (bar.ind.macdHistogram !== null) maxAbs = Math.max(maxAbs, Math.abs(bar.ind.macdHistogram));
    }
    return maxAbs > 0 ? maxAbs * 1.15 : 1;
  }, [slice]);

  const yForRsi = (val: number) => layout.subTop + layout.subH - (val / 100) * layout.subH;
  const yForMacd = (val: number) =>
    layout.subTop + layout.subH / 2 - (val / macdDomain) * (layout.subH / 2);

  const lastBar = slice[slice.length - 1];
  const activeBar = hoverIdx !== null && slice[hoverIdx] ? slice[hoverIdx] : lastBar;
  const priceTicks = useMemo(() => {
    const count = 6;
    const step = (priceDomain.max - priceDomain.min) / (count - 1);
    return Array.from({ length: count }, (_, i) => priceDomain.max - i * step);
  }, [priceDomain]);

  const xTickIndices = useMemo(() => {
    if (slice.length === 0) return [];
    const targetTicks = Math.min(8, Math.max(3, Math.floor(layout.innerW / 105)));
    const stride = Math.max(1, Math.floor(slice.length / targetTicks));
    const arr: number[] = [];
    for (let i = 0; i < slice.length; i += stride) arr.push(i);
    return arr;
  }, [slice.length, layout.innerW]);

  const handlePointerMove = (e: MouseEvent<SVGSVGElement>) => {
    if (slice.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - layout.padLeft;
    if (x < 0 || x > layout.innerW) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.max(0, Math.min(slice.length - 1, Math.floor(x / stepX)));
    setHoverIdx(idx);
  };

  const candleWidth = Math.max(2, Math.min(11, stepX * 0.66));

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Chart Toolbar */}
      <div className="px-4 py-2 border-b border-qd-border-subtle flex flex-wrap items-center justify-between gap-2 bg-qd-surface/60 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Style toggle */}
          <div className="flex items-center p-0.5 bg-qd-bg border border-qd-border-subtle rounded">
            {(['candles', 'area'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === m ? 'bg-qd-elevated text-qd-text' : 'text-qd-muted hover:text-qd-text'
                }`}
              >
                {m === 'candles' ? 'Candles' : 'Area'}
              </button>
            ))}
          </div>

          {/* Overlay toggles */}
          <button
            type="button"
            onClick={() => setShowEma((v) => !v)}
            aria-pressed={showEma}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showEma
                ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/35'
                : 'border-qd-border-subtle text-qd-muted hover:text-qd-text'
            }`}
          >
            EMA 9/21/50
          </button>
          <button
            type="button"
            onClick={() => setShowBb((v) => !v)}
            aria-pressed={showBb}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBb
                ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/35'
                : 'border-qd-border-subtle text-qd-muted hover:text-qd-text'
            }`}
          >
            Bollinger
          </button>
          <button
            type="button"
            onClick={() => setShowVwap((v) => !v)}
            aria-pressed={showVwap}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showVwap
                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                : 'border-qd-border-subtle text-qd-muted hover:text-qd-text'
            }`}
          >
            VWAP
          </button>
          <button
            type="button"
            onClick={() => setShowTargets((v) => !v)}
            aria-pressed={showTargets}
            className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTargets
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                : 'border-qd-border-subtle text-qd-muted hover:text-qd-text'
            }`}
          >
            TP / SL Lines
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* Sub-pane switcher */}
          <div className="flex items-center p-0.5 bg-qd-bg border border-qd-border-subtle rounded">
            {(['rsi', 'macd', 'none'] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSubPane(sp)}
                className={`px-2 py-1 text-[11px] font-medium rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  subPane === sp ? 'bg-qd-elevated text-qd-text' : 'text-qd-muted hover:text-qd-text'
                }`}
              >
                {sp === 'rsi' ? 'RSI' : sp === 'macd' ? 'MACD' : 'Off'}
              </button>
            ))}
          </div>

          {/* Visible Bars */}
          <div className="hidden sm:flex items-center p-0.5 bg-qd-bg border border-qd-border-subtle rounded">
            {VISIBLE_PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setVisibleCount(n)}
                className={`px-2 py-1 text-[11px] font-mono rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  visibleCount === n ? 'bg-qd-elevated text-qd-text' : 'text-qd-muted hover:text-qd-text'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Inline OHLC Readout */}
      {activeBar && (
        <div className="px-4 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums border-b border-qd-border-subtle/70 bg-qd-bg shrink-0">
          <span className="text-qd-dim">{formatDateTime(activeBar.time)}</span>
          <span>
            <span className="text-qd-dim mr-1">O</span>
            <span className="text-qd-text">{formatPrice(activeBar.open, activeBar.close)}</span>
          </span>
          <span>
            <span className="text-qd-dim mr-1">H</span>
            <span className="text-qd-text">{formatPrice(activeBar.high, activeBar.close)}</span>
          </span>
          <span>
            <span className="text-qd-dim mr-1">L</span>
            <span className="text-qd-text">{formatPrice(activeBar.low, activeBar.close)}</span>
          </span>
          <span>
            <span className="text-qd-dim mr-1">C</span>
            <span className={activeBar.close >= activeBar.open ? 'text-qd-bull' : 'text-qd-bear'}>
              {formatPrice(activeBar.close, activeBar.close)}
            </span>
          </span>
          <span>
            <span className="text-qd-dim mr-1">Vol</span>
            <span className="text-qd-muted">{formatCompactVolume(activeBar.volume)}</span>
          </span>
          {showEma && activeBar.ind.ema9 !== null && (
            <span className="text-sky-600 dark:text-sky-400">E9 {formatPrice(activeBar.ind.ema9, activeBar.close)}</span>
          )}
          {showEma && activeBar.ind.ema21 !== null && (
            <span className="text-violet-600 dark:text-violet-400">E21 {formatPrice(activeBar.ind.ema21, activeBar.close)}</span>
          )}
          {showVwap && activeBar.ind.vwap !== null && (
            <span className="text-amber-600 dark:text-amber-400">VWAP {formatPrice(activeBar.ind.vwap, activeBar.close)}</span>
          )}
          {subPane === 'rsi' && activeBar.ind.rsi14 !== null && (
            <span className="text-qd-muted">RSI {activeBar.ind.rsi14.toFixed(1)}</span>
          )}
        </div>
      )}

      {/* SVG Canvas */}
      <div
        ref={containerRef}
        data-testid="price-chart-canvas"
        className="flex-1 min-h-[290px] w-full relative bg-qd-bg select-none overflow-hidden"
      >
        {loading && slice.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-qd-muted font-mono">
            Subscribing to {symbol} {timeframe} WebSocket stream…
          </div>
        ) : slice.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-qd-muted">
            No candles available for {symbol}.
          </div>
        ) : (
          <svg
            width={size.width}
            height={size.height}
            onMouseMove={handlePointerMove}
            onMouseLeave={() => setHoverIdx(null)}
            className="block w-full h-full cursor-crosshair"
            role="img"
            aria-label={`${symbol} ${timeframe} interactive price chart`}
          >
            <defs>
              <linearGradient id="qdAreaFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="qdAreaFillBear" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ef4444" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Price Gridlines */}
            {priceTicks.map((val, i) => {
              const y = yForPrice(val);
              const hideForLiveTag =
                lastBar !== undefined && Math.abs(y - yForPrice(lastBar.close)) < 15;
              return (
                <g key={i}>
                  <line
                    x1={layout.padLeft}
                    y1={y}
                    x2={layout.padLeft + layout.innerW}
                    y2={y}
                    stroke="var(--qd-chart-grid)"
                    strokeWidth={1}
                  />
                  {!hideForLiveTag && (
                    <text
                      x={layout.padLeft + layout.innerW + 8}
                      y={y + 3.5}
                      fill="var(--qd-chart-tick)"
                      fontSize={10}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatPrice(val, lastBar?.close)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Bollinger Bands Fill & Strokes */}
            {showBb && bbPolygonPath && (
              <>
                <path d={bbPolygonPath} fill="var(--qd-chart-bb-fill)" />
                <path
                  d={buildPath((i) => slice[i].ind.bbUpper, yForPrice)}
                  fill="none"
                  stroke="var(--qd-chart-bb-stroke)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <path
                  d={buildPath((i) => slice[i].ind.bbLower, yForPrice)}
                  fill="none"
                  stroke="var(--qd-chart-bb-stroke)"
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              </>
            )}

            {/* Volume Histogram */}
            {slice.map((bar, i) => {
              const h = (bar.volume / maxVol) * layout.volH;
              const y = layout.padTop + layout.mainH - h;
              const isUp = bar.close >= bar.open;
              return (
                <rect
                  key={`vol-${bar.time}`}
                  x={xForIndex(i) - candleWidth / 2}
                  y={y}
                  width={candleWidth}
                  height={Math.max(1, h)}
                  fill={isUp ? 'var(--qd-chart-vol-up)' : 'var(--qd-chart-vol-down)'}
                />
              );
            })}

            {/* Main Price Series */}
            {mode === 'candles' ? (
              slice.map((bar, i) => {
                const x = xForIndex(i);
                const isUp = bar.close >= bar.open;
                const color = isUp ? '#10b981' : '#ef4444';
                const highY = yForPrice(bar.high);
                const lowY = yForPrice(bar.low);
                const openY = yForPrice(bar.open);
                const closeY = yForPrice(bar.close);
                const bodyTop = Math.min(openY, closeY);
                const bodyH = Math.max(1.5, Math.abs(closeY - openY));
                return (
                  <g key={`c-${bar.time}`}>
                    <line x1={x} y1={highY} x2={x} y2={lowY} stroke={color} strokeWidth={1.1} />
                    <rect
                      x={x - candleWidth / 2}
                      y={bodyTop}
                      width={candleWidth}
                      height={bodyH}
                      rx={0.6}
                      fill={color}
                    />
                  </g>
                );
              })
            ) : (
              (() => {
                const isPositive = slice[slice.length - 1].close >= slice[0].open;
                const linePath = buildPath((i) => slice[i].close, yForPrice);
                const baseY = layout.padTop + layout.mainH;
                const areaPath = `${linePath} L${xForIndex(slice.length - 1).toFixed(1)},${baseY} L${xForIndex(0).toFixed(1)},${baseY} Z`;
                return (
                  <>
                    <path d={areaPath} fill={isPositive ? 'url(#qdAreaFill)' : 'url(#qdAreaFillBear)'} />
                    <path
                      d={linePath}
                      fill="none"
                      stroke={isPositive ? '#10b981' : '#ef4444'}
                      strokeWidth={1.8}
                    />
                  </>
                );
              })()
            )}

            {/* Indicator Overlays */}
            {showEma && (
              <>
                <path
                  d={buildPath((i) => slice[i].ind.ema9, yForPrice)}
                  fill="none"
                  stroke="var(--qd-chart-ema9)"
                  strokeWidth={1.3}
                />
                <path
                  d={buildPath((i) => slice[i].ind.ema21, yForPrice)}
                  fill="none"
                  stroke="var(--qd-chart-ema21)"
                  strokeWidth={1.3}
                />
                <path
                  d={buildPath((i) => slice[i].ind.ema50, yForPrice)}
                  fill="none"
                  stroke="var(--qd-chart-ema50)"
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                />
              </>
            )}

            {showVwap && (
              <path
                d={buildPath((i) => slice[i].ind.vwap, yForPrice)}
                fill="none"
                stroke="var(--qd-chart-vwap)"
                strokeWidth={1.3}
              />
            )}

            {/* Active Signal TP / SL / Entry Horizontal Reference Lines */}
            {showTargets && signal && signal.direction !== 'NEUTRAL' && (
              <>
                {[
                  { price: signal.takeProfit, label: `TP ${formatPrice(signal.takeProfit, signal.entry)}`, color: 'var(--color-qd-bull)' },
                  { price: signal.stopLoss, label: `SL ${formatPrice(signal.stopLoss, signal.entry)}`, color: 'var(--color-qd-bear)' },
                ].map((lvl) => {
                  const y = yForPrice(lvl.price);
                  if (y < layout.padTop || y > layout.padTop + layout.mainH) return null;
                  return (
                    <g key={lvl.label}>
                      <line
                        x1={layout.padLeft}
                        y1={y}
                        x2={layout.padLeft + layout.innerW}
                        y2={y}
                        stroke={lvl.color}
                        strokeWidth={1}
                        strokeDasharray="5 4"
                        opacity={0.75}
                      />
                      <rect
                        x={layout.padLeft + 6}
                        y={y - 9}
                        width={96}
                        height={16}
                        rx={3}
                        fill="var(--color-qd-surface)"
                        stroke={lvl.color}
                        strokeWidth={0.8}
                      />
                      <text
                        x={layout.padLeft + 12}
                        y={y + 2.5}
                        fill={lvl.color}
                        fontSize={9.5}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight={600}
                      >
                        {lvl.label}
                      </text>
                    </g>
                  );
                })}
              </>
            )}

            {/* Live Last Price Tag */}
            {lastBar && (
              <g>
                <line
                  x1={layout.padLeft}
                  y1={yForPrice(lastBar.close)}
                  x2={layout.padLeft + layout.innerW}
                  y2={yForPrice(lastBar.close)}
                  stroke={lastBar.close >= lastBar.open ? '#10b981' : '#ef4444'}
                  strokeWidth={0.8}
                  strokeDasharray="2 3"
                  opacity={0.7}
                />
                <rect
                  x={layout.padLeft + layout.innerW + 2}
                  y={yForPrice(lastBar.close) - 9}
                  width={layout.padRight - 6}
                  height={18}
                  rx={3}
                  fill={lastBar.close >= lastBar.open ? '#059669' : '#dc2626'}
                />
                <text
                  x={layout.padLeft + layout.innerW + 7}
                  y={yForPrice(lastBar.close) + 3.5}
                  fill="#ffffff"
                  fontSize={10}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatPrice(lastBar.close, lastBar.close)}
                </text>
              </g>
            )}

            {/* Sub-Pane (RSI or MACD) */}
            {subPane !== 'none' && (
              <g>
                <line
                  x1={layout.padLeft}
                  y1={layout.subTop}
                  x2={layout.padLeft + layout.innerW}
                  y2={layout.subTop}
                  stroke="var(--color-qd-border)"
                  strokeWidth={1}
                />
                <text
                  x={layout.padLeft + 6}
                  y={layout.subTop + 12}
                  fill="var(--qd-chart-tick)"
                  fontSize={9.5}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {subPane === 'rsi' ? 'RSI (14)' : 'MACD (12, 26, 9)'}
                </text>

                {subPane === 'rsi' ? (
                  <>
                    {[70, 50, 30].map((lvl) => (
                      <g key={lvl}>
                        <line
                          x1={layout.padLeft}
                          y1={yForRsi(lvl)}
                          x2={layout.padLeft + layout.innerW}
                          y2={yForRsi(lvl)}
                          stroke={lvl === 50 ? 'var(--qd-chart-rsi-mid)' : 'var(--qd-chart-rsi-band)'}
                          strokeWidth={0.9}
                          strokeDasharray="3 3"
                        />
                        <text
                          x={layout.padLeft + layout.innerW + 8}
                          y={yForRsi(lvl) + 3}
                          fill="var(--qd-chart-tick)"
                          fontSize={9.5}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {lvl}
                        </text>
                      </g>
                    ))}
                    <path
                      d={buildPath((i) => slice[i].ind.rsi14, yForRsi)}
                      fill="none"
                      stroke="var(--qd-chart-ema9)"
                      strokeWidth={1.4}
                    />
                  </>
                ) : (
                  <>
                    <line
                      x1={layout.padLeft}
                      y1={yForMacd(0)}
                      x2={layout.padLeft + layout.innerW}
                      y2={yForMacd(0)}
                      stroke="var(--qd-chart-rsi-band)"
                      strokeWidth={0.9}
                    />
                    {slice.map((bar, i) => {
                      const h = bar.ind.macdHistogram;
                      if (h === null) return null;
                      const y0 = yForMacd(0);
                      const y1 = yForMacd(h);
                      return (
                        <rect
                          key={`mh-${bar.time}`}
                          x={xForIndex(i) - candleWidth / 2}
                          y={Math.min(y0, y1)}
                          width={candleWidth}
                          height={Math.max(1, Math.abs(y1 - y0))}
                          fill={h >= 0 ? 'var(--qd-chart-macd-up)' : 'var(--qd-chart-macd-down)'}
                        />
                      );
                    })}
                    <path
                      d={buildPath((i) => slice[i].ind.macdLine, yForMacd)}
                      fill="none"
                      stroke="var(--qd-chart-ema9)"
                      strokeWidth={1.2}
                    />
                    <path
                      d={buildPath((i) => slice[i].ind.macdSignal, yForMacd)}
                      fill="none"
                      stroke="var(--qd-chart-vwap)"
                      strokeWidth={1.1}
                    />
                  </>
                )}
              </g>
            )}

            {/* Time Axis */}
            {xTickIndices.map((idx) => (
              <text
                key={`t-${idx}`}
                x={xForIndex(idx)}
                y={size.height - 8}
                fill="var(--qd-chart-tick)"
                fontSize={10}
                textAnchor="middle"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatTimestamp(slice[idx].time, timeframe)}
              </text>
            ))}

            {/* Hover Crosshair */}
            {hoverIdx !== null && slice[hoverIdx] && (
              <g pointerEvents="none">
                <line
                  x1={xForIndex(hoverIdx)}
                  y1={layout.padTop}
                  x2={xForIndex(hoverIdx)}
                  y2={size.height - layout.padBottom}
                  stroke="var(--color-qd-accent)"
                  strokeWidth={0.8}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
                <circle
                  cx={xForIndex(hoverIdx)}
                  cy={yForPrice(slice[hoverIdx].close)}
                  r={3.5}
                  fill="var(--color-qd-accent)"
                  stroke="var(--color-qd-bg)"
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
