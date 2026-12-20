import { useEffect } from 'react';
import { ColophonImprint } from '../components/ColophonFooter';
import { LangToggle, ModeToggle } from '../components/LangModeToggles';
import { formatLongDate } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';

interface RootPageProps {
  locale: Locale;
  mode: ColorMode;
  onToggleLocale: () => void;
  onToggleMode: () => void;
}

// DESIGN.md §5.11 & ADR 0004: static masthead-only page disclosing zero items, view names, slugs, or /admin link.
export function RootPage({ locale, mode, onToggleLocale, onToggleMode }: RootPageProps) {
  const dict = getDictionary(locale);
  const today = new Date();

  useEffect(() => {
    document.title = dict.rootHead;
  }, [dict.rootHead]);

  return (
    <main className="px-4 py-20 flex justify-center">
      <div className="w-full max-w-[560px] text-center">
        <div className="flex flex-wrap items-center justify-between gap-3 t-label t-ink2 pb-2">
          <span>{formatLongDate(today, locale)}</span>
          <span className="inline-flex items-center gap-3">
            <LangToggle locale={locale} onToggle={onToggleLocale} />
            <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
          </span>
        </div>
        <div className="oxford" />
        <h1 className="t-display-900 masthead-title">{dict.rootHead}</h1>
        <div className="oxford" />
        <p className="italic text-[17px] pt-5 mx-auto max-w-[52ch]">{dict.rootBody}</p>
        <div className="mt-10 pt-3 rule-t t-label t-ink2">
          <ColophonImprint locale={locale} showApprox={false} year={today.getFullYear()} />
        </div>
      </div>
    </main>
  );
}
