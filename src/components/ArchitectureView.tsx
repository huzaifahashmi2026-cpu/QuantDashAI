import { ExternalLink, Globe, Megaphone, Radio, ShieldCheck, TrendingUp } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { MonetagAdSlot } from './MonetagAdSlot';

interface ArchitectureViewProps {
  exchangeLabel: string;
  latencyMs: number | null;
  connected: boolean;
}

export function ArchitectureView({ exchangeLabel, latencyMs, connected }: ArchitectureViewProps) {
  return (
    <main className="flex-1 overflow-y-auto bg-qd-bg">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-12">
        {/* Hero with generated institutional asset */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-4">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-qd-text text-balance">
              Real-Time WebSocket Architecture &amp; Discovery
            </h1>
            <p className="text-base text-qd-muted leading-relaxed max-w-2xl">
              QuantDash AI replaces REST polling with a full-duplex WebSocket streaming hub, pairing sub-millisecond quantitative signal scoring and deterministic strategy backtesting with structured search and AI answer-engine indexing.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-mono text-qd-muted pt-1">
              <span>Feed: {exchangeLabel}</span>
              <span aria-hidden="true">·</span>
              <span>Socket: {connected ? 'Connected' : 'Reconnecting'}</span>
              {latencyMs !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>RTT: {latencyMs} ms</span>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-md overflow-hidden border border-qd-border bg-qd-surface relative min-h-[200px]">
            <img
              src="/og-image.jpg"
              alt="QuantDash AI institutional quantitative equity curves on deep slate backdrop"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        {/* Core Pipeline Stages */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-qd-border pt-10">
          <article className="space-y-2.5">
            <div className="flex items-center gap-2 text-qd-text font-semibold text-sm">
              <Radio size={16} className="text-qd-bull" aria-hidden="true" />
              01. WebSocket Ingestion
            </div>
            <p className="text-sm text-qd-muted leading-relaxed">
              Server-side multiplexer mounted at <code className="font-mono text-xs text-qd-text">/ws/market</code> streams Binance <code className="font-mono text-xs text-qd-text">@ticker</code> and <code className="font-mono text-xs text-qd-text">@aggTrade</code> feeds with automatic failover to Coinbase Exchange WebSockets and live candle aggregation.
            </p>
          </article>

          <article className="space-y-2.5">
            <div className="flex items-center gap-2 text-qd-text font-semibold text-sm">
              <TrendingUp size={16} className="text-qd-accent" aria-hidden="true" />
              02. Instant Signal &amp; Backtester
            </div>
            <p className="text-sm text-qd-muted leading-relaxed">
              Every tick updates Wilder-smoothed RSI, Stochastic RSI, MACD, EMA (9/21/50), Bollinger Bands, ADX, and Rolling VWAP. The same pure math powers the bar-by-bar historical backtesting engine with conservative SL-first fills, fees, slippage, and Sharpe/Sortino math.
            </p>
          </article>

          <article className="space-y-2.5">
            <div className="flex items-center gap-2 text-qd-text font-semibold text-sm">
              <ShieldCheck size={16} className="text-qd-warn" aria-hidden="true" />
              03. AI Synthesis &amp; Guardrails
            </div>
            <p className="text-sm text-qd-muted leading-relaxed">
              On-demand thesis generation runs strictly server-side through the <code className="font-mono text-xs text-qd-text">@google/genai</code> Interactions API with schema-constrained JSON output and validated symbol/timeframe allowlists.
            </p>
          </article>
        </section>

        {/* SEO & AI Answer Engine Index */}
        <section className="border-t border-qd-border pt-10 space-y-5">
          <div className="flex items-center gap-2">
            <Globe size={18} className="text-qd-text" aria-hidden="true" />
            <h2 className="text-xl font-semibold text-qd-text">Search Engine &amp; AI Discovery Assets</h2>
          </div>
          <p className="text-sm text-qd-muted max-w-2xl leading-relaxed">
            QuantDash AI publishes live Schema.org JSON-LD graphs (<code className="font-mono text-xs text-qd-text">WebApplication</code>, <code className="font-mono text-xs text-qd-text">WebSite</code>, <code className="font-mono text-xs text-qd-text">FAQPage</code>, <code className="font-mono text-xs text-qd-text">BreadcrumbList</code>), OpenGraph/Twitter share cards, and machine-readable manifests for search engines and AI assistants.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { href: '/llms.txt', title: 'llms.txt', desc: 'Concise Markdown index for ChatGPT, Perplexity, Gemini, and Claude.' },
              { href: '/llms-full.txt', title: 'llms-full.txt', desc: 'Detailed technical spec, indicator formulas, and FAQ reference.' },
              { href: '/sitemap.xml', title: 'sitemap.xml', desc: 'Dynamic XML sitemap with canonical URLs and trading pair routes.' },
              { href: '/robots.txt', title: 'robots.txt', desc: 'Explicit crawler permissions for search and AI indexing bots.' },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="p-4 bg-qd-surface border border-qd-border hover:border-qd-accent/60 rounded-md transition-colors group"
              >
                <div className="flex items-center justify-between text-sm font-mono font-semibold text-qd-text">
                  <span>{item.title}</span>
                  <ExternalLink size={13} className="text-qd-dim group-hover:text-qd-text" aria-hidden="true" />
                </div>
                <p className="text-xs text-qd-muted mt-1.5 leading-relaxed">{item.desc}</p>
              </a>
            ))}
          </div>
        </section>

        {/* Monetag Ad Integration Guide */}
        <section id="monetag-setup" className="border-t border-qd-border pt-10 space-y-5">
          <div className="flex items-center gap-2">
            <Megaphone size={18} className="text-qd-bull" aria-hidden="true" />
            <h2 className="text-xl font-semibold text-qd-text">Monetag Ad Integration</h2>
          </div>
          <p className="text-sm text-qd-muted max-w-2xl leading-relaxed">
            QuantDash AI includes clean, dismissible, clearly labeled ad slots designed to stay out of the way of live charts. Add your Monetag values inside <strong className="text-qd-text">Settings &gt; Secrets</strong> to activate real ad serving and site verification:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 bg-qd-surface border border-qd-border rounded-md space-y-1.5">
              <div className="font-mono font-semibold text-qd-text">MONETAG_VERIFICATION</div>
              <p className="text-qd-muted leading-relaxed">
                Your Monetag site verification token. Automatically injected into the HTML <code className="font-mono text-qd-text">&lt;meta name=&quot;monetag&quot;&gt;</code> tag for instant domain approval.
              </p>
            </div>
            <div className="p-4 bg-qd-surface border border-qd-border rounded-md space-y-1.5">
              <div className="font-mono font-semibold text-qd-text">VITE_MONETAG_ZONE_ID</div>
              <p className="text-qd-muted leading-relaxed">
                Your numeric Monetag ad Zone ID (e.g., <code className="font-mono text-qd-text">1234567</code>) attached to each responsive ad slot container.
              </p>
            </div>
            <div className="p-4 bg-qd-surface border border-qd-border rounded-md space-y-1.5">
              <div className="font-mono font-semibold text-qd-text">VITE_MONETAG_SCRIPT_URL</div>
              <p className="text-qd-muted leading-relaxed">
                Your official HTTPS Monetag tag script URL. Loaded safely and asynchronously only inside designated ad slots.
              </p>
            </div>
          </div>

          <MonetagAdSlot placement="inline" />
        </section>

        {/* Frequently Asked Questions (mirrors JSON-LD FAQPage) */}
        <section className="border-t border-qd-border pt-10 space-y-4">
          <h2 className="text-xl font-semibold text-qd-text">Technical FAQ</h2>
          <div className="divide-y divide-qd-border border-y border-qd-border">
            {[
              {
                q: 'How does QuantDash AI achieve real-time tick-by-tick signal updates?',
                a: 'The server upgrades client connections to full-duplex WebSockets at /ws/market and fans out live exchange ticker and trade events directly to subscribed browsers. Each tick incrementally updates the active OHLCV bar and recomputes the multi-factor quantitative signal without waiting for REST polling intervals.',
              },
              {
                q: 'How are Total Return, Win Rate, and Maximum Drawdown calculated in the backtester?',
                a: 'Equity is marked to market on every bar after subtracting per-side trading fees and slippage. Maximum Drawdown measures the largest peak-to-trough equity drop in both dollars and percentage terms, and Win Rate counts closed trades whose net P&L (after fees) exceeds zero.',
              },
              {
                q: 'Are the generated signals financial advice?',
                a: 'No. QuantDash AI is an analytical and educational tool. Backtested results simulate historical execution and do not guarantee future performance.',
              },
            ].map((item) => (
              <div key={item.q} className="py-4">
                <h3 className="text-sm font-semibold text-qd-text">{item.q}</h3>
                <p className="text-sm text-qd-muted mt-1.5 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Clean Footer */}
        <footer className="border-t border-qd-border pt-6 pb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-qd-dim">
          <div className="flex items-center gap-3">
            <BrandLogo size={20} />
            <span>For research &amp; education only — not financial advice.</span>
          </div>
          <div className="flex items-center gap-4">
            <a href="/llms.txt" target="_blank" rel="noopener noreferrer" className="hover:text-qd-text">
              llms.txt
            </a>
            <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="hover:text-qd-text">
              Sitemap
            </a>
            <a href="/robots.txt" target="_blank" rel="noopener noreferrer" className="hover:text-qd-text">
              robots.txt
            </a>
          </div>
        </footer>
      </div>
    </main>
  );
}
