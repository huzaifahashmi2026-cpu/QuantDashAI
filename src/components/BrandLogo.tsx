interface BrandLogoProps {
  size?: number;
  showText?: boolean;
  className?: string;
}

export function BrandLogo({ size = 26, showText = true, className = '' }: BrandLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="qdMarkBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#121a28" />
            <stop offset="100%" stopColor="#090c12" />
          </linearGradient>
          <linearGradient id="qdMarkPulse" x1="12" y1="44" x2="50" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="14"
          fill="url(#qdMarkBg)"
          stroke="#263348"
          strokeWidth="2.5"
        />
        <line x1="17" y1="36" x2="17" y2="49" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        <rect x="14.5" y="40" width="5" height="6" rx="1" fill="#475569" />
        <line x1="27" y1="26" x2="27" y2="48" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        <rect x="24.5" y="30" width="5" height="12" rx="1" fill="#10b981" fillOpacity="0.4" />
        <line x1="37" y1="29" x2="37" y2="46" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        <rect x="34.5" y="33" width="5" height="8" rx="1" fill="#38bdf8" fillOpacity="0.35" />
        <line x1="47" y1="16" x2="47" y2="42" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        <rect x="44.5" y="21" width="5" height="14" rx="1" fill="#10b981" fillOpacity="0.5" />
        <path
          d="M12 44 L23 32 L32 37 L49 18"
          stroke="url(#qdMarkPulse)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="49" cy="18" r="3.8" fill="#10b981" stroke="#090c12" strokeWidth="1.6" />
      </svg>
      {showText && (
        <span className="font-bold tracking-tight text-qd-text whitespace-nowrap">
          QuantDash <span className="text-qd-bull font-semibold">AI</span>
        </span>
      )}
    </span>
  );
}
