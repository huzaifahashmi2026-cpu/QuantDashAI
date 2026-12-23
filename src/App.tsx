import { useEffect, useState } from 'react';
import { Moon, RefreshCw, Sun, Wifi, WifiOff, X } from 'lucide-react';
import { useMarketSocket } from './hooks/useMarketSocket';
import { BrandLogo } from './components/BrandLogo';
import { WatchlistSidebar } from './components/WatchlistSidebar';
import { PriceChart } from './components/PriceChart';
import { SignalPanel } from './components/SignalPanel';
import { BacktestDashboard } from './components/BacktestDashboard';
import { ArchitectureView } from './components/ArchitectureView';
import { DEFAULT_SYMBOLS, type AISignalAnalysis, type Timeframe } from './types/market';
import { formatCompactVolume, formatPercent, formatPrice } from './utils/format';

type AppView = 'terminal' | 'backtest' | 'architecture';

function getInitialView(): AppView {
  if (typeof window === 'undefined') return 'terminal';
  const v = new URLSearchParams(window.location.search).get('view');
  if (v === 'backtest' || v === 'architecture') return v;
  return 'terminal';
}

function getInitialSymbol(): string {
  if (typeof window === 'undefined') return 'BTC/USDT';
  const s = new URLSearchParams(window.location.search).get('symbol')?.toUpperCase();
  if (s && (DEFAULT_SYMBOLS as readonly string[]).includes(s)) return s;
  return 'BTC/USDT';
}

export default function App() {
  const [view, setView] = useState<AppView>(getInitialView);
  const [symbol, setSymbol] = useState<string>(getInitialSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>('1h');

  const [aiAnalysis, setAiAnalysis] = useState<AISignalAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('qd_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#090c12' : '#f6f8fb');
    try {
      localStorage.setItem('qd_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('qd_hide_guide') !== '1';
    } catch {
      return true;
    }
  });

  const dismissGuide = () => {
    setShowGuide(false);
    try {
      localStorage.setItem('qd_hide_guide', '1');
    } catch {
      // ignore storage errors
    }
  };

  const openMonetagSetup = () => {
    setView('architecture');
    setTimeout(() => {
      document.getElementById('monetag-setup')?.scrollIntoView({ behavior: 'smooth' });
    }, 80);
  };

  const market = useMarketSocket(symbol, timeframe);
  const activeTicker = market.tickers[symbol];

  // Sync URL query params + document title for dynamic SEO / deep links
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (view === 'terminal') params.delete('view');
    else params.set('view', view);
    if (symbol === 'BTC/USDT') params.delete('symbol');
    else params.set('symbol', symbol);

    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState({}, '', nextUrl);

    if (view === 'backtest') {
      document.title = `Backtest ${symbol} (${timeframe}) – QuantDash AI`;
    } else if (view === 'architecture') {
      document.title = 'Architecture & AI Discovery – QuantDash AI';
    } else {
      const priceStr = activeTicker ? ` $${formatPrice(activeTicker.price, activeTicker.price)}` : '';
      document.title = `${symbol}${priceStr} · QuantDash AI Terminal`;
    }
  }, [view, symbol, timeframe, activeTicker?.price]);

  // Clear AI thesis when symbol/timeframe changes
  useEffect(() => {
    setAiAnalysis(null);
    setAiError(null);
  }, [symbol, timeframe]);

  const handleRunAiAnalysis = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe }),
      });
      const data = await res.json();
      if (data.success && data.analysis) {
        setAiAnalysis(data.analysis);
      } else {
        setAiError(data.error || 'AI synthesis request failed.');
      }
    } catch (err) {
      setAiError((err as Error).message || 'Network error while reaching AI endpoint.');
    } finally {
      setAiLoading(false);
    }
  };

  const isConnected = market.connectionState === 'connected';
  const changePositive = (activeTicker?.change24h ?? 0) >= 0;
  const flashClass =
    market.lastFlash === 'up'
      ? 'tick-flash-up'
      : market.lastFlash === 'down'
        ? 'tick-flash-down'
        : '';

  return (
    <div className="flex flex-col h-screen bg-qd-bg text-qd-text overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:bg-qd-accent focus:text-white focus:rounded-md focus:text-xs"
      >
        Skip to main content
      </a>

      {/* Top Bar Contract: 3 clean zones (Brand | Single-line Nav | Primary Action) */}
      <header className="h-14 shrink-0 px-2 sm:px-6 border-b border-qd-border bg-qd-surface flex items-center justify-between gap-1.5 sm:gap-6">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setView('terminal');
          }}
          aria-label="QuantDash AI home"
          className="text-xs sm:text-base whitespace-nowrap shrink-0 flex items-center"
        >
          <BrandLogo size={22} />
        </a>

        <nav aria-label="Primary navigation" className="flex items-center gap-2 sm:gap-7 text-[11px] sm:text-sm font-medium">
          {(
            [
              { id: 'terminal', label: 'Terminal' },
              { id: 'backtest', label: 'Backtest' },
              { id: 'architecture', label: 'Architecture' },
            ] as const
          ).map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-qd-bull text-qd-text'
                    : 'border-transparent text-qd-muted hover:text-qd-text'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
            className="p-1.5 text-qd-muted hover:text-qd-text bg-qd-elevated/80 hover:bg-qd-elevated border border-qd-border rounded-md transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'light' ? (
              <Moon size={14} aria-hidden="true" />
            ) : (
              <Sun size={14} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!isConnected) market.reconnect();
              else setView(view === 'backtest' ? 'terminal' : 'backtest');
            }}
            aria-label={isConnected ? `Feed status: ${market.exchangeLabel} connected` : 'Reconnect WebSocket stream'}
            className={`px-2 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
              isConnected
                ? 'bg-qd-elevated/80 hover:bg-qd-elevated text-qd-text border border-qd-border'
                : 'bg-qd-bear/10 text-qd-bear border border-qd-bear/35 hover:bg-qd-bear/15'
            }`}
          >
            {isConnected ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-qd-bull shrink-0" aria-hidden="true" />
                <Wifi size={13} className="text-qd-bull" aria-hidden="true" />
                <span className="hidden sm:inline">{market.exchangeLabel}</span>
              </>
            ) : (
              <>
                <WifiOff size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Reconnect</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content Views */}
      {view === 'terminal' && (
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
          <WatchlistSidebar
            symbol={symbol}
            timeframe={timeframe}
            tickers={market.tickers}
            onSelectSymbol={setSymbol}
            onSelectTimeframe={setTimeframe}
            onConfigureAds={openMonetagSetup}
          />

          {/* Center Chart Workspace */}
          <main id="main-content" className="flex-1 flex flex-col min-w-0 min-h-[460px] lg:min-h-0 bg-qd-bg">
            {/* Friendly Quick-Start Guide for First-Time Visitors */}
            {showGuide && (
              <div
                role="region"
                aria-label="Quick start guide"
                className="px-4 py-2 bg-qd-elevated/70 border-b border-qd-border flex items-start sm:items-center justify-between gap-3 text-xs shrink-0"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-qd-muted min-w-0">
                  <span className="font-semibold text-qd-text">Quick Start:</span>
                  <span>1. Pick a coin</span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span>2. Check Buy / Sell &amp; targets</span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setView('backtest')}
                    className="text-qd-bull hover:underline font-medium cursor-pointer text-left"
                  >
                    3. Test results in Backtest
                  </button>
                </div>
                <button
                  type="button"
                  onClick={dismissGuide}
                  aria-label="Dismiss quick start guide"
                  className="text-qd-dim hover:text-qd-text p-0.5 shrink-0 cursor-pointer"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}
            {/* Live Ticker Telemetry Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-qd-border bg-qd-surface/40 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 shrink-0">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <h1 className="text-lg sm:text-xl font-bold font-mono tracking-tight text-qd-text">
                  {symbol}
                </h1>
                {activeTicker && (
                  <span
                    data-testid="live-price"
                    className={`text-lg sm:text-xl font-semibold font-mono tabular-nums px-1.5 rounded transition-colors ${flashClass} ${
                      changePositive ? 'text-qd-bull' : 'text-qd-bear'
                    }`}
                  >
                    ${formatPrice(activeTicker.price, activeTicker.price)}
                  </span>
                )}
                {activeTicker && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      changePositive ? 'text-qd-bull' : 'text-qd-bear'
                    }`}
                  >
                    {formatPercent(activeTicker.change24h)} (24h)
                  </span>
                )}
              </div>

              {activeTicker && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-qd-muted">
                  <div>
                    <span className="text-qd-dim mr-1.5">24h H</span>
                    <span className="text-qd-text">{formatPrice(activeTicker.high24h, activeTicker.price)}</span>
                  </div>
                  <div>
                    <span className="text-qd-dim mr-1.5">24h L</span>
                    <span className="text-qd-text">{formatPrice(activeTicker.low24h, activeTicker.price)}</span>
                  </div>
                  <div className="hidden sm:block">
                    <span className="text-qd-dim mr-1.5">Vol</span>
                    <span className="text-qd-text">{formatCompactVolume(activeTicker.volume24h)}</span>
                  </div>
                  {market.latencyMs !== null && (
                    <div className="hidden md:block">
                      <span className="text-qd-dim mr-1.5">WS RTT</span>
                      <span className="text-qd-text">{market.latencyMs}ms</span>
                    </div>
                  )}
                  <div className="hidden md:block text-qd-dim">
                    {market.tickCount} ticks
                  </div>
                </div>
              )}
            </div>

            {market.error && (
              <div className="px-4 py-2 bg-qd-bear/10 border-b border-qd-bear/30 text-xs text-qd-bear flex items-center justify-between gap-2 shrink-0">
                <span>{market.error}</span>
                <button
                  type="button"
                  onClick={market.reconnect}
                  className="inline-flex items-center gap-1 underline hover:opacity-80 cursor-pointer"
                >
                  <RefreshCw size={12} aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}

            {market.dataSource === 'demo-feed' && !market.error && (
              <div className="px-4 py-1.5 bg-qd-warn/10 border-b border-qd-warn/25 text-[11px] text-qd-warn shrink-0">
                Simulated real-time WebSocket tick feed active (public exchange WebSockets unavailable on this network).
              </div>
            )}

            <div className="flex-1 min-h-0 flex flex-col">
              <PriceChart
                symbol={symbol}
                timeframe={timeframe}
                candles={market.candles}
                signal={market.signal}
                loading={market.loading}
              />
            </div>
          </main>

          <SignalPanel
            symbol={symbol}
            timeframe={timeframe}
            signal={market.signal}
            signalHistory={market.signalHistory}
            trades={market.trades}
            aiAnalysis={aiAnalysis}
            aiLoading={aiLoading}
            aiError={aiError}
            onRunAiAnalysis={handleRunAiAnalysis}
          />
        </div>
      )}

      {view === 'backtest' && (
        <BacktestDashboard
          symbol={symbol}
          timeframe={timeframe}
          candles={market.candles}
          onSelectTimeframe={setTimeframe}
          onConfigureAds={openMonetagSetup}
        />
      )}

      {view === 'architecture' && (
        <ArchitectureView
          exchangeLabel={market.exchangeLabel}
          latencyMs={market.latencyMs}
          connected={isConnected}
        />
      )}
    </div>
  );
}
