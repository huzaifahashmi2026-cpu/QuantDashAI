import { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface InfoTipProps {
  label: string;
  text: string;
  align?: 'left' | 'right';
}

export function InfoTip({ label, text, align = 'left' }: InfoTipProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center align-middle">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`Explain ${label}`}
        aria-expanded={open}
        className="text-qd-dim hover:text-qd-text transition-colors p-0.5 cursor-pointer"
      >
        <HelpCircle size={12} aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          className={`absolute bottom-full mb-1.5 z-40 w-56 p-2.5 rounded-md bg-qd-surface border border-qd-border text-[11px] font-sans font-normal leading-relaxed text-qd-text shadow-md ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <strong className="block text-qd-text font-semibold mb-0.5">{label}</strong>
          <span className="text-qd-muted">{text}</span>
        </span>
      )}
    </span>
  );
}
