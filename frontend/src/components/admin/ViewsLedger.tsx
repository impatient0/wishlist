import type { ViewConfigDto } from '../../lib/api';
import { formatBudgetBounds, formatItemNumber } from '../../lib/format';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';

interface ViewsLedgerProps {
  locale: Locale;
  views: readonly ViewConfigDto[];
  loading: boolean;
  onNewView: () => void;
  onEditView: (view: ViewConfigDto) => void;
  onDeleteView: (view: ViewConfigDto) => void;
  onCopyLink: (shareUrl: string) => void;
}

// DESIGN.md §5.3 & ADR 0004: saved views planner ledger (zero reservation state).
export function ViewsLedger({
  locale,
  views,
  loading,
  onNewView,
  onEditView,
  onDeleteView,
  onCopyLink,
}: ViewsLedgerProps) {
  const dict = getDictionary(locale);

  const summarizeView = (view: ViewConfigDto): string => {
    const parts: string[] = [];
    if (view.selectionMode === 'dynamic') {
      const budget = formatBudgetBounds(view, locale);
      if (budget) {
        parts.push(budget);
      }
      if (view.filterTags.length > 0) {
        parts.push(view.filterTags.map((tag) => `#${tag}`).join(' · '));
      }
      if (parts.length === 0) {
        parts.push(dict.adminViewNoFilters);
      }
    }
    if (view.includedItemIds.length > 0) {
      parts.push(dict.adminViewPinnedCount(view.includedItemIds.length));
    }
    if (view.excludedItemIds.length > 0) {
      parts.push(dict.adminViewExcludedCount(view.excludedItemIds.length));
    }
    return parts.join(' · ') || dict.adminViewPinnedCount(0);
  };

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <span className="t-mono text-[13px] t-ink2">{dict.adminViewsCount(views.length)}</span>
        <button type="button" className="btn btn-primary" onClick={onNewView}>
          {dict.adminNewView}
        </button>
      </div>

      {loading && views.length === 0 ? (
        <p className="italic t-ink2 py-10 text-center">{dict.loading}</p>
      ) : views.length === 0 ? (
        <div className="ledger-shell py-12 px-6 pl-[72px]">
          <p className="italic t-ink2">{dict.adminEmptyViews}</p>
        </div>
      ) : (
        <div className="ledger-shell">
          {views.map((view, idx) => (
            <div key={view.id} className="view-ledger-row">
              <div className="ledger-num t-mono text-[13px] t-ink2">
                {formatItemNumber(idx + 1)}
              </div>

              <div className="ledger-main">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="t-display text-[20px] break-words">{view.name}</span>
                  <span className="t-label t-verm">
                    {view.selectionMode === 'dynamic'
                      ? dict.adminViewModeDynamic
                      : dict.adminViewModeManual}
                  </span>
                </div>

                {view.description.trim().length > 0 ? (
                  <p className="text-[14px] t-ink2 mt-1 max-w-[65ch]">{view.description}</p>
                ) : null}

                <p className="text-[13px] t-ink2 mt-1.5">{summarizeView(view)}</p>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <a
                    href={view.shareUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="link link-plain link-inline t-mono text-[12px] t-ink2 break-all"
                  >
                    {view.shareUrl} ↗
                  </a>
                </div>
              </div>

              <div className="ledger-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onCopyLink(view.shareUrl)}
                >
                  {dict.copyLink}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onEditView(view)}
                >
                  {dict.adminEdit}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => onDeleteView(view)}
                >
                  {dict.adminDelete}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
