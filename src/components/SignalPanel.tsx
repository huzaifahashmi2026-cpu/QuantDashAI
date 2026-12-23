import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Calculator, Loader2, Minus, Sparkles, AlertCircle } from 'lucide-react';
import type { AISignalAnalysis, QuantSignal, Timeframe, TradePrint } from '../types/market';
import { formatCurrency, formatPrice, formatTimeOnly } from '../utils/format';
import { InfoTip } from './InfoTip';

interface SignalPanelProps {
  symbol: string;
  timeframe: Timeframe;
  signal: QuantSignal | null;
  signalHistory: QuantSignal[];
  trades: TradePrint[];
  aiAnalysis: AISignalAnalysis | null;
  aiLoading: boolean;
  aiError: string | null;
  onRunAiAnalysis: () => void;
}

type PanelTab = 'signal' | 'tape' | 'history';

export function SignalPanel({
  symbol,
  timeframe,
  signal,
  signalHistory,
  trades,
  aiAnalysis,
  aiLoading,
  aiError,
  onRunAiAnalysis,
}: SignalPanelProps) {
  const [tab, setTab] = useState<PanelTab>('signal');
  const [accountSize, setAccountSize] = useState('10000');
  const [riskPct, setRiskPct] = useState('1.5');

  const parsedAccount = Math.max(0, Number(accountSize) || 0);
  const parsedRiskPct = Math.max(0.1, Math.min(25, Number(riskPct) || 1));
  const dollarRisk = parsedAccount * (parsedRiskPct / 100);
  const stopDist = signal ? Math.abs(signal.entry - signal.stopLoss) : 0;
  const units = stopDist > 0 ? dollarRisk / stopDist : 0;
  const notionalValue = signal ? units * signal.entry : 0;
  const potentialReward = signal ? Math.abs(signal.takeProfit - signal.entry) * units : 0;

  const isBuy = signal?.direction === 'BUY';
  const isSell = signal?.direction === 'SELL';

  return (
    <aside
      aria-label="Real-time signal intelligence and execution sizing"
      className="w-full xl:w-[344px] shrink-0 bg-qd-surface border-t xl:border-t-0 xl:border-l border-qd-border flex flex-col min-h-0"
    >
      {/* Segmented Panel Switcher */}
      <div className="px-4 py-2.5 border-b border-qd-border flex items-center gap-1">
        <div role="tablist" aria-label="Signal panel view" className="grid grid-cols-3 gap-1 w-full p-1 bg-qd-bg border border-qd-border-subtle rounded-md">
          {[
            { id: 'signal', label: 'Signal' },
            { id: 'tape', label: `Tape (${trades.length})` },
            { id: 'history', label: `Log (${signalHistory.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id as PanelTab)}
              className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-qd-elevated text-qd-text border border-qd-border'
                  : 'text-qd-muted hover:text-qd-text'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {tab === 'signal' && (
          <div className="divide-y divide-qd-border">
            {/* Live Quant Signal Readout */}
            <section className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-qd-text inline-flex items-center gap-1.5">
                  Live Quantitative Signal
                  <InfoTip
                    label="How to read this signal"
                    text="Combines trend, momentum, and volume indicators in real time. BUY leans upward, SELL leans downward, and NEUTRAL means wait."
                  />
                </h2>
                <span className="text-[11px] font-mono text-qd-dim">
                  {symbol} · {timeframe}
                </span>
              </div>

              {signal ? (
                <div className="space-y-4">
                  {/* Direction + Score */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {isBuy ? (
                        <ArrowUpRight size={20} className="text-qd-bull" aria-hidden="true" />
                      ) : isSell ? (
                        <ArrowDownRight size={20} className="text-qd-bear" aria-hidden="true" />
                      ) : (
                        <Minus size={20} className="text-qd-muted" aria-hidden="true" />
                      )}
                      <span
                        data-testid="live-signal-direction"
                        className={`text-xl font-bold font-mono tracking-tight ${
                          isBuy ? 'text-qd-bull' : isSell ? 'text-qd-bear' : 'text-qd-text'
                        }`}
                      >
                        {signal.direction}
                      </span>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-qd-text">
                        {signal.confidence}% conf.
                      </div>
                      <div className="text-[11px] text-qd-muted">
                        Score {signal.score > 0 ? `+${signal.score}` : signal.score} / 100
                      </div>
                    </div>
                  </div>

                  {/* Conviction Meter */}
                  <div>
                    <div className="h-1.5 w-full bg-qd-bg rounded-full overflow-hidden relative">
                      <div className="absolute left-1/2 top-0 bottom-0 w-px bg-qd-border" />
                      <div
                        className={`absolute top-0 bottom-0 transition-all duration-300 ${
                          signal.score >= 0 ? 'bg-qd-bull' : 'bg-qd-bear'
                        }`}
                        style={{
                          left: signal.score >= 0 ? '50%' : `${50 + signal.score / 2}%`,
                          width: `${Math.min(50, Math.abs(signal.score) / 2)}%`,
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-qd-dim mt-1">
                      <span>-100 Sell</span>
                      <span>0</span>
                      <span>+100 Buy</span>
                    </div>
                  </div>

                  {/* Entry / TP / SL Grid */}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 py-2 font-mono tabular-nums text-xs">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-qd-muted inline-flex items-center gap-1 whitespace-nowrap">
                        Entry
                      </span>
                      <span className="text-sm text-qd-text font-medium">{formatPrice(signal.entry, signal.entry)}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-qd-muted inline-flex items-center gap-1 whitespace-nowrap">
                        R:R
                        <InfoTip
                          label="Risk-to-Reward"
                          text="1 : 2.0 means you aim to make $2 for every $1 risked if the trade hits Take Profit before Stop Loss."
                          align="right"
                        />
                      </span>
                      <span className="text-sm text-qd-text font-medium">1 : {signal.riskReward.toFixed(1)}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-qd-muted inline-flex items-center gap-1 whitespace-nowrap">
                        Take Profit
                        <InfoTip
                          label="Take Profit (TP)"
                          text="Suggested price level to lock in gains automatically based on recent market volatility."
                        />
                      </span>
                      <span className="text-sm text-qd-bull font-medium">{formatPrice(signal.takeProfit, signal.entry)}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-qd-muted inline-flex items-center gap-1 whitespace-nowrap">
                        Stop Loss
                        <InfoTip
                          label="Stop Loss (SL)"
                          text="Protective exit price to cap your loss if the price moves against your trade."
                          align="right"
                        />
                      </span>
                      <span className="text-sm text-qd-bear font-medium">{formatPrice(signal.stopLoss, signal.entry)}</span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-qd-muted">{signal.rationale}</p>

                  {/* Multi-Factor Breakdown */}
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between text-[11px] text-qd-dim">
                      <span>Factor Breakdown</span>
                      <span>Weight · Score</span>
                    </div>
                    {signal.factors.map((f) => (
                      <div key={f.name} className="space-y-0.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-qd-text/90 font-medium">{f.name}</span>
                          <span className="font-mono tabular-nums text-[11px] text-qd-muted">
                            {f.weight}% ·{' '}
                            <span
                              className={
                                f.score > 10
                                  ? 'text-qd-bull'
                                  : f.score < -10
                                    ? 'text-qd-bear'
                                    : 'text-qd-muted'
                              }
                            >
                              {f.score > 0 ? `+${f.score}` : f.score}
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1 bg-qd-bg rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                f.score >= 0 ? 'bg-qd-bull' : 'bg-qd-bear'
                              }`}
                              style={{ width: `${Math.min(100, Math.abs(f.score))}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono text-qd-dim shrink-0 text-right whitespace-nowrap">
                            {f.reading.replace(' vol', '')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-qd-muted py-4">Computing live quantitative signals from stream…</p>
              )}
            </section>

            {/* Position Size & Risk Calculator */}
            <section className="p-4">
              <div className="flex items-center gap-2 mb-3">
                <Calculator size={14} className="text-qd-muted" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-qd-text inline-flex items-center gap-1.5">
                  Position Sizer
                  <InfoTip
                    label="Position Sizer"
                    text="Enter your account balance and max % you are willing to lose on one trade to see how much to buy."
                  />
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label htmlFor="calc-account" className="block text-[11px] text-qd-muted mb-1">
                    Account ($)
                  </label>
                  <input
                    id="calc-account"
                    type="number"
                    min="0"
                    step="100"
                    value={accountSize}
                    onChange={(e) => setAccountSize(e.target.value)}
                    className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                  />
                </div>
                <div>
                  <label htmlFor="calc-risk" className="block text-[11px] text-qd-muted mb-1">
                    Risk / Trade (%)
                  </label>
                  <input
                    id="calc-risk"
                    type="number"
                    min="0.1"
                    max="25"
                    step="0.25"
                    value={riskPct}
                    onChange={(e) => setRiskPct(e.target.value)}
                    className="w-full bg-qd-bg border border-qd-border rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-qd-text focus:outline-none focus:border-qd-accent"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-y-2 text-xs font-mono tabular-nums">
                <span className="text-qd-muted">Max Risk</span>
                <span className="text-right text-qd-bear">{formatCurrency(dollarRisk)}</span>
                <span className="text-qd-muted">Target Gain</span>
                <span className="text-right text-qd-bull">{formatCurrency(potentialReward)}</span>
                <span className="text-qd-muted">Units ({symbol.split('/')[0]})</span>
                <span className="text-right text-qd-text">{units > 0 ? units.toFixed(4) : '—'}</span>
                <span className="text-qd-muted">Notional</span>
                <span className="text-right text-qd-text">{formatCurrency(notionalValue)}</span>
              </div>
            </section>

            {/* AI Market Synthesis */}
            <section className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-qd-text">AI Market Synthesis</h2>
                <span className="text-[11px] text-qd-dim">On-demand</span>
              </div>

              <button
                type="button"
                onClick={onRunAiAnalysis}
                disabled={aiLoading || !signal}
                className="w-full bg-qd-accent hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-xs py-2.5 px-4 rounded-md transition-opacity flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {aiLoading ? (
                  <>
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    Synthesizing Thesis…
                  </>
                ) : (
                  <>
                    <Sparkles size={14} aria-hidden="true" />
                    Run AI Analysis
                  </>
                )}
              </button>

              {aiError && (
                <div role="alert" className="mt-3 p-3 rounded-md bg-qd-bear/10 border border-qd-bear/30 text-xs text-qd-bear flex items-start gap-2">
                  <AlertCircle size={14} className="text-qd-bear shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{aiError}</span>
                </div>
              )}

              {aiAnalysis && (
                <div className="mt-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-qd-text">
                      {aiAnalysis.signal} · {aiAnalysis.confidencePct}%
                    </span>
                    <span className="text-qd-muted">{aiAnalysis.marketRegime}</span>
                  </div>
                  <p className="text-qd-muted leading-relaxed">{aiAnalysis.rationale}</p>
                  <div className="grid grid-cols-2 gap-2 font-mono tabular-nums pt-1">
                    <div>
                      <span className="block text-[10px] text-qd-dim">AI Support</span>
                      <span className="text-qd-bull">
                        {aiAnalysis.keyLevels.support.map((v) => formatPrice(v, aiAnalysis.entry)).join(' / ') || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-qd-dim">AI Resistance</span>
                      <span className="text-qd-bear">
                        {aiAnalysis.keyLevels.resistance.map((v) => formatPrice(v, aiAnalysis.entry)).join(' / ') || '—'}
                      </span>
                    </div>
                  </div>
                  {aiAnalysis.risks.length > 0 && (
                    <div className="pt-1">
                      <span className="block text-[11px] font-medium text-qd-text mb-1">Key Risks</span>
                      <ul className="list-disc list-inside space-y-1 text-qd-muted">
                        {aiAnalysis.risks.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'tape' && (
          <div className="p-4">
            <div className="flex items-center justify-between text-[11px] text-qd-dim pb-2 border-b border-qd-border-subtle">
              <span>Price</span>
              <span>Size</span>
              <span>Time</span>
            </div>
            {trades.length === 0 ? (
              <p className="py-8 text-center text-xs text-qd-dim">Waiting for incoming trade prints…</p>
            ) : (
              <div className="divide-y divide-qd-border-subtle/50 font-mono tabular-nums text-xs">
                {trades.map((tr) => (
                  <div key={tr.id} className="py-1.5 flex items-center justify-between">
                    <span className={tr.side === 'buy' ? 'text-qd-bull' : 'text-qd-bear'}>
                      {formatPrice(tr.price, tr.price)}
                    </span>
                    <span className="text-qd-text/85">{tr.quantity.toFixed(4)}</span>
                    <span className="text-qd-dim">{formatTimeOnly(tr.timestamp)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="p-4">
            {signalHistory.length === 0 ? (
              <p className="py-8 text-center text-xs text-qd-dim">Signal transitions appear here as ticks arrive.</p>
            ) : (
              <div className="divide-y divide-qd-border-subtle space-y-0">
                {signalHistory.map((item) => (
                  <div key={item.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono">
                        <span
                          className={`font-semibold ${
                            item.direction === 'BUY'
                              ? 'text-qd-bull'
                              : item.direction === 'SELL'
                                ? 'text-qd-bear'
                                : 'text-qd-muted'
                          }`}
                        >
                          {item.direction}
                        </span>
                        <span className="text-qd-text">{item.symbol}</span>
                        <span className="text-qd-dim">{item.timeframe}</span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-qd-muted mt-0.5">
                        {formatPrice(item.entry, item.entry)} · Score {item.score > 0 ? `+${item.score}` : item.score}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-qd-dim shrink-0">
                      {formatTimeOnly(item.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
