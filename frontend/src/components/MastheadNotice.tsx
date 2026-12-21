import type { ReactNode } from 'react';
import { formatLongDate } from '../lib/format';
import type { ColorMode, Locale } from '../lib/prefs';
import { ColophonFooter } from './ColophonFooter';
import { LangToggle, ModeToggle } from './LangModeToggles';

interface MastheadNoticeProps {
  date: Date;
  locale: Locale;
  mode: ColorMode;
  heading: string;
  body: string;
  onToggleLocale: () => void;
  onToggleMode: () => void;
  children?: ReactNode;
}

// Shared 560px masthead notice layout for root not-found and public view not-found/error states.
export function MastheadNotice({
  date,
  locale,
  mode,
  heading,
  body,
  onToggleLocale,
  onToggleMode,
  children,
}: MastheadNoticeProps) {
  return (
    <main className="px-4 py-20 flex justify-center">
      <div className="w-full max-w-[560px] text-center">
        <div className="flex flex-wrap items-center justify-between gap-3 t-label t-ink2 pb-2">
          <span>{formatLongDate(date, locale)}</span>
          <span className="inline-flex items-center gap-3">
            <LangToggle locale={locale} onToggle={onToggleLocale} />
            <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
          </span>
        </div>
        <div className="oxford" />
        <h1 className="t-display-900 masthead-title">{heading}</h1>
        <div className="oxford" />
        <p className="italic text-[17px] pt-5 mx-auto max-w-[52ch]">{body}</p>
        {children}
        <ColophonFooter locale={locale} showApprox={false} />
      </div>
    </main>
  );
}
