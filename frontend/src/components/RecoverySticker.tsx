import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';

interface RecoveryStickerProps {
  locale: Locale;
  code: string;
  onCopyCode: () => void;
  onCopyLink: () => void;
  onDismiss: () => void;
}

// DESIGN.md §5.7: perforated tear-off recovery sticker shown once after the first reservation.
export function RecoverySticker({
  locale,
  code,
  onCopyCode,
  onCopyLink,
  onDismiss,
}: RecoveryStickerProps) {
  const dict = getDictionary(locale);

  return (
    <section className="sticker my-6 max-w-[640px] mx-auto" aria-label={dict.stickerHead}>
      <div className="flex items-center justify-between px-4 py-1.5 t-label t-ink2">
        <span>✂ {dict.tearLine}</span>
        <button type="button" className="link t-ink2" onClick={onDismiss}>
          {dict.tear} ✕
        </button>
      </div>
      <div className="perf" aria-hidden="true" />
      <div className="px-4 pt-3 pb-4">
        <div className="t-label">{dict.stickerHead}</div>
        <p className="text-[15px] mt-1">{dict.stickerBody}</p>
        <div className="t-mono font-bold text-[20px] tracking-[0.08em] mt-3 select-all break-all">
          {code}
        </div>
        <div className="flex flex-wrap gap-3 mt-3">
          <button type="button" className="btn btn-primary" onClick={onCopyCode}>
            {dict.copyCode}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCopyLink}>
            {dict.copyLink}
          </button>
        </div>
      </div>
    </section>
  );
}
