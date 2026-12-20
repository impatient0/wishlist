import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';

interface ColophonImprintProps {
  locale: Locale;
  showApprox: boolean;
  year: number;
}

export function ColophonImprint({ locale, showApprox, year }: ColophonImprintProps) {
  const dict = getDictionary(locale);
  return (
    <span>
      {showApprox ? `${dict.approx} · ` : null}
      {dict.typeset} <span className="handle">impatient0</span> · § {year}
    </span>
  );
}

interface ColophonFooterProps {
  locale: Locale;
  showApprox: boolean;
  leftText?: string;
}

// DESIGN.md §5.1: plain book colophon with zero technical jargon or FX provider details.
export function ColophonFooter({ locale, showApprox, leftText }: ColophonFooterProps) {
  const dict = getDictionary(locale);
  const year = new Date().getFullYear();
  return (
    <footer className="colophon">
      <div className="oxford" />
      <div className="flex flex-wrap justify-between gap-2 pt-3 t-label t-ink2">
        <span>{leftText ?? dict.colophon}</span>
        <ColophonImprint locale={locale} showApprox={showApprox} year={year} />
      </div>
    </footer>
  );
}
