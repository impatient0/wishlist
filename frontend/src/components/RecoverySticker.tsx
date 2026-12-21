import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';

interface RecoveryStickerProps {
  locale: Locale;
  code: string;
  onCopyCode: () => void;
  onCopyLink: () => void;
  onDismiss: () => void;
}

// DESIGN.md §5.7 & §6: non-blocking top-pinned perforated recovery slip with inline SVG copy & scissors-cross glyphs.
export function RecoverySticker({
  locale,
  code,
  onCopyCode,
  onCopyLink,
  onDismiss,
}: RecoveryStickerProps) {
  const dict = getDictionary(locale);

  return (
    <div className="recovery-slip-anchor">
      <section className="sticker" aria-label={dict.stickerPrompt}>
        <div className="flex items-center justify-between gap-3 pl-3 pr-0.5 py-0.5">
          <span className="t-label t-ink2">{dict.stickerPrompt}</span>
          <button
            type="button"
            className="recovery-slip-close"
            onClick={onDismiss}
            aria-label={dict.tear}
            title={dict.tear}
          >
            <svg
              className="recovery-icon-scissors"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="6" cy="6" r="3" />
              <circle cx="6" cy="18" r="3" />
              <line x1="20" y1="4" x2="8.12" y2="15.88" />
              <line x1="14.47" y1="14.48" x2="20" y2="20" />
              <line x1="8.12" y1="8.12" x2="12" y2="12" />
            </svg>
          </button>
        </div>
        <div className="perf" aria-hidden="true" />
        <div className="recovery-slip-body">
          <span className="t-mono font-bold text-[15px] tracking-[0.06em] select-all whitespace-nowrap">
            {code}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn btn-primary btn-icon recovery-slip-btn"
              onClick={onCopyCode}
              aria-label={dict.copyCode}
              title={dict.copyCode}
            >
              <svg
                className="recovery-icon-copy"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="miter"
                aria-hidden="true"
              >
                <path d="M5.5 5.5V2.5H13.5V10.5H10.5" />
                <rect x="2.5" y="5.5" width="8" height="8" />
              </svg>
            </button>
            <button
              type="button"
              className="btn btn-secondary recovery-slip-btn"
              onClick={onCopyLink}
              aria-label={dict.copyLink}
              title={dict.copyLink}
            >
              {dict.stickerLink}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
