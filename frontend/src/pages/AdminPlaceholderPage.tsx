import { useEffect } from 'react';
import { ColophonFooter } from '../components/ColophonFooter';
import { LangToggle, ModeToggle } from '../components/LangModeToggles';
import { formatLongDate } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';

interface AdminPlaceholderPageProps {
  locale: Locale;
  mode: ColorMode;
  onToggleLocale: () => void;
  onToggleMode: () => void;
}

// Minimal spoiler-free /admin placeholder shell until Slice 11 implements the full ledger UI (ADR 0007).
export function AdminPlaceholderPage({
  locale,
  mode,
  onToggleLocale,
  onToggleMode,
}: AdminPlaceholderPageProps) {
  const dict = getDictionary(locale);
  const today = new Date();

  useEffect(() => {
    document.title = dict.adminPlaceholderHead;
  }, [dict.adminPlaceholderHead]);

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3 t-label t-ink2 pb-2">
        <span>{formatLongDate(today, locale)}</span>
        <span className="inline-flex items-center gap-3">
          <LangToggle locale={locale} onToggle={onToggleLocale} />
          <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
        </span>
      </div>
      <div className="oxford" />
      <div className="flex items-baseline justify-between gap-3 py-4">
        <h1 className="t-display-900 text-[32px]">{dict.adminPlaceholderHead}</h1>
        <span className="t-label t-ink2">{dict.adminLedger}</span>
      </div>
      <div className="rule-t pt-6 pb-8">
        <p className="italic text-[17px] t-ink2 max-w-[60ch]">{dict.adminPlaceholderBody}</p>
      </div>
      <ColophonFooter locale={locale} showApprox={false} leftText={dict.adminLedger} />
    </main>
  );
}
