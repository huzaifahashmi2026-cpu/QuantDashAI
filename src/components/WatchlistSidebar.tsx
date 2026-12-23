import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { DEFAULT_SYMBOLS, SUPPORTED_TIMEFRAMES, type TickerUpdate, type Timeframe } from '../types/market';
import { formatPercent, formatPrice } from '../utils/format';
import { MonetagAdSlot } from './MonetagAdSlot';

interface WatchlistSidebarProps {
  symbol: string;
  timeframe: Timeframe;
  tickers: Record<string, TickerUpdate>;
  onSelectSymbol: (symbol: string) => void;
  onSelectTimeframe: (tf: Timeframe) => void;
  onConfigureAds?: () => void;
}

export function WatchlistSidebar({
  symbol,
  timeframe,
  tickers,
  onSelectSymbol,
  onSelectTimeframe,
  onConfigureAds,
}: WatchlistSidebarProps) {
  const [query, setQuery] = useState('');

  const filteredSymbols = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...DEFAULT_SYMBOLS];
    return DEFAULT_SYMBOLS.filter((s) => s.toLowerCase().includes(q));
  }, [query]);

  return (
    <aside
      aria-label="Markets watchlist and timeframe selector"
      className="w-full lg:w-[248px] shrink-0 bg-qd-surface border-b lg:border-b-0 lg:border-r border-qd-border flex flex-col min-h-0"
    >
      {/* Timeframe Switcher */}
      <div className="px-4 py-3.5 border-b border-qd-border">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-qd-muted">Timeframe</span>
          <span className="text-[11px] font-mono text-qd-dim">Spot OHLCV</span>
        </div>
        <div role="group" aria-label="Chart timeframe" className="grid grid-cols-4 gap-1 p-1 bg-qd-bg rounded-md border border-qd-border-subtle">
          {SUPPORTED_TIMEFRAMES.map((tf) => {
            const active = timeframe === tf;
            return (
              <button
                key={tf}
                type="button"
                onClick={() => onSelectTimeframe(tf)}
                aria-pressed={active}
                className={`py-1.5 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-qd-elevated text-qd-text shadow-xs border border-qd-border'
                    : 'text-qd-muted hover:text-qd-text'
                }`}
              >
                {tf}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search */}
      <div className="px-4 pt-3.5 pb-2">
        <label htmlFor="market-search" className="sr-only">
          Filter markets
        </label>
        <div className="relative">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-qd-dim pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="market-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter pairs (BTC, SOL…)"
            className="w-full bg-qd-bg border border-qd-border rounded-md pl-8 pr-3 py-1.5 text-xs text-qd-text placeholder:text-qd-dim focus:outline-none focus:border-qd-accent transition-colors"
          />
        </div>
      </div>

      {/* Column Headers */}
      <div className="px-4 py-1.5 flex items-center justify-between text-[11px] text-qd-dim border-b border-qd-border-subtle">
        <span>Pair</span>
        <span>Last / 24h</span>
      </div>

      {/* Scrollable Market Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-qd-border-subtle max-h-40 lg:max-h-none">
        {filteredSymbols.length === 0 ? (
          <div className="px-4 py-6 text-xs text-qd-dim text-center">No pairs match “{query}”</div>
        ) : (
          filteredSymbols.map((s) => {
            const tick = tickers[s];
            const active = s === symbol;
            const [base, quote] = s.split('/');
            const up = (tick?.change24h ?? 0) >= 0;
            return (
              <button
                key={s}
                type="button"
                onClick={() => onSelectSymbol(s)}
                aria-current={active ? 'true' : undefined}
                className={`w-full px-4 py-2.5 flex items-center justify-between text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-qd-elevated text-qd-text'
                    : 'hover:bg-qd-elevated/60 text-qd-muted hover:text-qd-text'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1 font-mono text-xs font-semibold tabular-nums">
                    <span className={active ? 'text-qd-text' : 'text-qd-text/90'}>{base}</span>
                    <span className="text-qd-dim font-normal">/{quote}</span>
                  </div>
                  <div className="text-[11px] text-qd-dim truncate">
                    {active ? 'Active stream' : 'Perpetual spot'}
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                  <div className="text-xs text-qd-text">
                    {tick ? formatPrice(tick.price, tick.price) : '—'}
                  </div>
                  <div className={`text-[11px] ${up ? 'text-qd-bull' : 'text-qd-bear'}`}>
                    {tick ? formatPercent(tick.change24h, 2) : '—'}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Polite Sponsored Slot (Desktop only so mobile stays focused on the chart) */}
      <div className="hidden lg:block shrink-0">
        <MonetagAdSlot placement="sidebar" onConfigureClick={onConfigureAds} />
      </div>
    </aside>
  );
}
