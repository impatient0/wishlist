import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';

interface LangToggleProps {
  locale: Locale;
  onToggle: () => void;
}

export function LangToggle({ locale, onToggle }: LangToggleProps) {
  const dict = getDictionary(locale);
  return (
    <button
      type="button"
      className="link link-plain t-label"
      onClick={onToggle}
      aria-label={dict.langToggleLabel}
    >
      {locale === 'ru' ? (
        <>
          <span>РУС</span>
          <span className="t-ink2">{'\u00A0/\u00A0ENG'}</span>
        </>
      ) : (
        <>
          <span className="t-ink2">{'РУС\u00A0/\u00A0'}</span>
          <span>ENG</span>
        </>
      )}
    </button>
  );
}

interface ModeToggleProps {
  locale: Locale;
  mode: ColorMode;
  onToggle: () => void;
}

export function ModeToggle({ locale, mode, onToggle }: ModeToggleProps) {
  const dict = getDictionary(locale);
  return (
    <button
      type="button"
      className="link link-plain t-label"
      onClick={onToggle}
      aria-label={dict.modeToggleLabel}
    >
      {mode === 'light' ? (
        <>
          <span>{dict.day}</span>
          <span className="t-ink2">{`\u00A0/\u00A0${dict.night}`}</span>
        </>
      ) : (
        <>
          <span className="t-ink2">{`${dict.day}\u00A0/\u00A0`}</span>
          <span>{dict.night}</span>
        </>
      )}
    </button>
  );
}
