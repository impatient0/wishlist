import type { AdminCurrenciesResponse } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';

interface FxStatusStripProps {
  locale: Locale;
  currencies: AdminCurrenciesResponse | null;
  refreshing: boolean;
  error: string | null;
  onRefresh: () => void;
}

// Admin-only FX status strip showing provider/timestamp and manual refresh (ADR 0006).
export function FxStatusStrip({
  locale,
  currencies,
  refreshing,
  error,
  onRefresh,
}: FxStatusStripProps) {
  const dict = getDictionary(locale);

  const statusText = (() => {
    if (currencies === null || currencies.updatedAt === null) {
      return dict.adminFxEmpty;
    }
    const when = formatDateTime(currencies.updatedAt, locale);
    const count = currencies.currencies.length;
    if (currencies.provider) {
      return dict.adminFxMeta(when, currencies.provider, count);
    }
    return dict.adminFxMetaNoProvider(when, count);
  })();

  return (
    <section className="fx-strip" aria-label={dict.adminFxLabel}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="t-label t-ink2">{dict.adminFxLabel}</span>
          <span className="t-mono text-[13px] t-ink2">{statusText}</span>
        </div>
        {error ? (
          <p className="t-verm text-[13px] mt-1" role="alert">
            ☞ {error}
          </p>
        ) : null}
      </div>

      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={refreshing}
        onClick={onRefresh}
      >
        ↻ {refreshing ? dict.adminFxRefreshing : dict.adminFxRefresh}
      </button>
    </section>
  );
}
