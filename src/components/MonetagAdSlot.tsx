import { useEffect, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';

export type AdPlacement = 'leaderboard' | 'sidebar' | 'inline';

interface MonetagAdSlotProps {
  placement: AdPlacement;
  zoneId?: string;
  scriptUrl?: string;
  enabled?: boolean;
  onConfigureClick?: () => void;
  className?: string;
}

const ALLOWED_MONETAG_HOSTS = new Set([
  'monetag.com',
  'alwingulla.com',
  'otieu.com',
  'libtl.com',
  'nap5k.com',
  'thaudray.com',
  'gizokraijaw.net',
  'pertawee.net',
  'tzegilo.com',
  'grookilte.net',
  'bvtpk.com',
]);

function isSafeMonetagScriptUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const isAllowed = [...ALLOWED_MONETAG_HOSTS].some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
    return isAllowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function sanitizeZoneId(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  return /^[0-9]{4,14}$/.test(cleaned) ? cleaned : null;
}

const SLOT_LABELS: Record<AdPlacement, { format: string; title: string; copy: string }> = {
  leaderboard: {
    format: '728×90 Banner',
    title: 'Sponsored Placement · Monetag Ready',
    copy: 'Non-intrusive leaderboard slot. Connect your Monetag Zone ID to monetize free market data.',
  },
  sidebar: {
    format: 'Compact Slot',
    title: 'Sponsored · Monetag',
    copy: 'Connect your Zone ID in Secrets to activate this ad slot.',
  },
  inline: {
    format: 'Responsive Unit',
    title: 'Sponsored Placement · Monetag Ready',
    copy: 'Supports native banner & vignette-free Monetag display zones.',
  },
};

export function MonetagAdSlot({
  placement,
  zoneId,
  scriptUrl,
  enabled = true,
  onConfigureClick,
  className = '',
}: MonetagAdSlotProps) {
  const [dismissed, setDismissed] = useState(false);
  const slotRef = useRef<HTMLDivElement | null>(null);

  const envZoneId = sanitizeZoneId(zoneId ?? import.meta.env.VITE_MONETAG_ZONE_ID);
  const envScriptUrl = isSafeMonetagScriptUrl(scriptUrl ?? import.meta.env.VITE_MONETAG_SCRIPT_URL);
  const isConfigured = Boolean(envZoneId || envScriptUrl);

  useEffect(() => {
    if (!enabled || dismissed || !isConfigured || !slotRef.current) return;
    if (!envScriptUrl) return;

    const container = slotRef.current;
    const script = document.createElement('script');
    script.src = envScriptUrl;
    script.async = true;
    script.setAttribute('data-cfasync', 'false');
    if (envZoneId) {
      script.setAttribute('data-zone', envZoneId);
    }
    container.appendChild(script);

    return () => {
      if (script.parentNode === container) {
        container.removeChild(script);
      }
    };
  }, [enabled, dismissed, isConfigured, envScriptUrl, envZoneId]);

  if (!enabled || dismissed) return null;

  const meta = SLOT_LABELS[placement];

  if (placement === 'sidebar') {
    return (
      <div
        role="complementary"
        aria-label="Sponsored advertisement"
        data-testid={`ad-slot-${placement}`}
        data-monetag-zone={envZoneId ?? 'unconfigured'}
        className={`p-3 bg-qd-bg border-t border-qd-border text-xs ${className}`}
      >
        <div className="flex items-center justify-between text-[10px] text-qd-dim mb-1.5">
          <span>Sponsored</span>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Hide ad slot"
            className="hover:text-qd-text p-0.5 cursor-pointer"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
        <div ref={slotRef} className="min-h-[44px] flex flex-col justify-center">
          {!isConfigured ? (
            <div className="space-y-1">
              <div className="font-medium text-qd-muted">{meta.title}</div>
              <p className="text-[11px] text-qd-dim leading-snug">{meta.copy}</p>
              {onConfigureClick && (
                <button
                  type="button"
                  onClick={onConfigureClick}
                  className="text-[11px] text-qd-accent hover:underline inline-flex items-center gap-1 pt-0.5 cursor-pointer"
                >
                  Setup guide <ExternalLink size={10} aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-qd-dim font-mono">
              Monetag Zone {envZoneId ?? 'active'}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="complementary"
      aria-label="Sponsored advertisement"
      data-testid={`ad-slot-${placement}`}
      data-monetag-zone={envZoneId ?? 'unconfigured'}
      className={`px-4 py-3 bg-qd-surface border border-qd-border rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div ref={slotRef} className="flex-1 min-w-0">
        {!isConfigured ? (
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <span className="text-[10px] font-mono text-qd-dim uppercase tracking-wider">
              Sponsored
            </span>
            <span className="text-xs font-medium text-qd-text">{meta.title}</span>
            <span className="text-xs text-qd-muted">
              {meta.format} · {meta.copy}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-qd-muted">
            <span className="text-[10px] font-mono text-qd-dim uppercase tracking-wider">
              Sponsored
            </span>
            <span>Monetag ad unit active (Zone {envZoneId ?? 'custom'})</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {!isConfigured && onConfigureClick && (
          <button
            type="button"
            onClick={onConfigureClick}
            className="text-xs font-medium text-qd-accent hover:underline transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            Connect Monetag
            <ExternalLink size={12} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss advertisement"
          className="text-qd-dim hover:text-qd-text p-1 rounded transition-colors cursor-pointer"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
