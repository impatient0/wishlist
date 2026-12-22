import type { AdminItemDto, AdminItemGroupDto } from '../../lib/api';
import {
  buildAdminLedgerEntries,
  findAutoCoverItem,
  type LedgerStatusTab,
} from '../../lib/adminState';
import { ALL_TAG } from '../../lib/viewState';
import {
  extractSafeShopLink,
  formatItemNumber,
  formatMoney,
  formatPriceRange,
  formatShortDate,
} from '../../lib/format';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { AdminThumbnail } from './AdminThumbnail';

interface ItemsLedgerProps {
  locale: Locale;
  items: readonly AdminItemDto[];
  catalogItems: readonly AdminItemDto[];
  groups: readonly AdminItemGroupDto[];
  allTags: readonly string[];
  loading: boolean;
  error: string | null;
  statusTab: LedgerStatusTab;
  selectedTag: string;
  searchQuery: string;
  pendingItemIds: ReadonlySet<string>;
  onRetry: () => void;
  onStatusTabChange: (tab: LedgerStatusTab) => void;
  onTagChange: (tag: string) => void;
  onSearchChange: (query: string) => void;
  onNewItem: () => void;
  onNewGroup: () => void;
  onEditItem: (item: AdminItemDto) => void;
  onEditGroup: (group: AdminItemGroupDto) => void;
  onDeleteGroup: (group: AdminItemGroupDto) => void;
  onArchiveToggle: (item: AdminItemDto) => void;
  onDeleteItem: (item: AdminItemDto) => void;
}

// DESIGN.md §5.3 & ADRs 0004/0009: spoiler-free planner ledger with adjacent grouped rows and 1px comb bracket.
export function ItemsLedger({
  locale,
  items,
  catalogItems,
  groups,
  allTags,
  loading,
  error,
  statusTab,
  selectedTag,
  searchQuery,
  pendingItemIds,
  onRetry,
  onStatusTabChange,
  onTagChange,
  onSearchChange,
  onNewItem,
  onNewGroup,
  onEditItem,
  onEditGroup,
  onDeleteGroup,
  onArchiveToggle,
  onDeleteItem,
}: ItemsLedgerProps) {
  const dict = getDictionary(locale);
  const includeEmptyGroups =
    statusTab !== 'archived' && selectedTag === ALL_TAG && searchQuery.trim().length === 0;
  const entries = buildAdminLedgerEntries(items, groups, includeEmptyGroups);
  const catalogById = new Map(catalogItems.map((item) => [item.id, item]));

  let rowCounter = 0;

  const renderItemRow = (item: AdminItemDto, showCoverChip: boolean) => {
    rowCounter += 1;
    const num = rowCounter;
    const archived = item.archivedAt !== null;
    const pending = pendingItemIds.has(item.id);
    const shopLink = extractSafeShopLink(item.link);

    return (
      <div key={item.id} className="ledger-row" role="row">
        <div className="ledger-num t-mono text-[13px] t-ink2" role="cell">
          {formatItemNumber(num)}
        </div>

        <div className="ledger-thumb-cell" role="cell">
          <AdminThumbnail
            imageUrl={item.image?.url ?? null}
            alt={item.name}
            catalogNumber={num}
          />
        </div>

        <div className="ledger-main" role="cell">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span
              className={`t-display text-[20px] break-words ${
                archived ? 'ledger-title-archived' : ''
              }`}
            >
              {item.name}
            </span>
            {showCoverChip ? (
              <span className="cover-chip">{dict.adminGroupCoverChip}</span>
            ) : null}
            {archived ? (
              <span className="t-label t-verm">{dict.adminArchivedBadge}</span>
            ) : null}
          </div>

          {item.tags.length > 0 || shopLink ? (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-1">
              {item.tags.length > 0 ? (
                <span className="text-[12px] font-bold t-ink2 tracking-[0.02em]">
                  {item.tags.map((tag) => `#${tag}`).join(' · ')}
                </span>
              ) : null}
              {shopLink ? (
                <a
                  href={shopLink.href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="link link-plain link-inline t-label t-ink2"
                >
                  {shopLink.host} ↗
                </a>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="ledger-meta" role="presentation">
          <div className="ledger-price" role="cell">
            {item.price !== null ? (
              <span className="t-mono font-bold text-[14px] whitespace-nowrap">
                {formatMoney(item.price.amount, item.price.currency, locale)}
              </span>
            ) : (
              <span className="t-label t-ink2 whitespace-nowrap">{dict.anyBudget}</span>
            )}
          </div>

          <div className="ledger-updated t-mono text-[13px] t-ink2 whitespace-nowrap" role="cell">
            {formatShortDate(item.updatedAt, locale)}
          </div>
        </div>

        <div className="ledger-actions" role="cell">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => onEditItem(item)}
          >
            {dict.adminEdit}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => onArchiveToggle(item)}
          >
            {archived ? dict.adminRestore : dict.adminArchive}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={pending}
            onClick={() => onDeleteItem(item)}
          >
            {dict.adminDelete}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section>
      <div className="controls-bar pt-4">
        <div className="tabs tabs-sm" role="tablist">
          {(['active', 'archived', 'all'] as const).map((tab) => {
            const label =
              tab === 'active'
                ? dict.adminStatusActive
                : tab === 'archived'
                  ? dict.adminStatusArchived
                  : dict.adminStatusAll;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={statusTab === tab}
                className={`tab ${statusTab === tab ? 'tab-active' : ''}`}
                onClick={() => onStatusTabChange(tab)}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pb-2">
          <label htmlFor="admin-item-search" className="sr-only">
            {dict.adminSearchLabel}
          </label>
          <input
            id="admin-item-search"
            type="search"
            className="field sm:w-[240px]"
            placeholder={dict.adminSearchPlaceholder}
            maxLength={200} // Matches listItemsQuerySchema.properties.search.maxLength (ADR 0006).
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          <button type="button" className="btn btn-secondary" onClick={onNewGroup}>
            {dict.adminNewGroup}
          </button>
          <button type="button" className="btn btn-primary" onClick={onNewItem}>
            {dict.adminNewItem}
          </button>
        </div>
      </div>

      {allTags.length > 0 ? (
        <div className="rubric-bar" role="group" aria-label={dict.rubric}>
          <span className="t-label t-ink2 mr-1">{dict.rubric}</span>
          <button
            type="button"
            className={`rubric-btn ${selectedTag === ALL_TAG ? 'rubric-on' : ''}`}
            aria-pressed={selectedTag === ALL_TAG}
            onClick={() => onTagChange(ALL_TAG)}
          >
            {dict.all}
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`rubric-btn ${selectedTag === tag ? 'rubric-on' : ''}`}
              aria-pressed={selectedTag === tag}
              onClick={() => onTagChange(selectedTag === tag ? ALL_TAG : tag)}
            >
              #{tag}
            </button>
          ))}
        </div>
      ) : (
        <div className="h-3" />
      )}

      {error !== null ? (
        <div
          className="ledger-shell py-10 px-6 pl-[72px] flex flex-wrap items-center justify-between gap-3"
          role="alert"
        >
          <p className="t-verm text-[14px]">☞ {error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            {dict.retry}
          </button>
        </div>
      ) : loading && entries.length === 0 ? (
        <p className="italic t-ink2 py-10 text-center">{dict.loading}</p>
      ) : entries.length === 0 ? (
        <div className="ledger-shell py-12 px-6 pl-[72px]">
          <p className="italic t-ink2">
            {statusTab === 'archived' ? dict.adminEmptyArchived : dict.adminEmptyItems}
          </p>
        </div>
      ) : (
        <div className="ledger-shell" role="table" aria-label={dict.adminTabItems}>
          <div className="ledger-head t-label t-ink2" role="row">
            <span className="text-center" role="columnheader">
              {dict.adminColNo}
            </span>
            <span aria-hidden="true" role="columnheader" />
            <span role="columnheader">{dict.adminColItem}</span>
            <span className="text-right" role="columnheader">
              {dict.adminColPrice}
            </span>
            <span className="text-right" role="columnheader">
              {dict.adminColUpdated}
            </span>
            <span className="text-right" role="columnheader">
              {dict.adminColActions}
            </span>
          </div>

          {entries.map((entry) => {
            if (entry.kind === 'item') {
              return renderItemRow(entry.item, false);
            }

            const { group, items: groupItems } = entry;
            const selectedCoverItem =
              group.coverItemId !== null ? (catalogById.get(group.coverItemId) ?? null) : null;
            const autoCoverItem =
              group.coverImage === null && group.coverItemId === null
                ? findAutoCoverItem(groupItems)
                : null;
            const coverSummary =
              group.coverImage !== null
                ? dict.adminGroupCoverCustomSummary
                : selectedCoverItem !== null
                  ? dict.adminGroupCoverItemSummary(selectedCoverItem.name)
                  : dict.adminGroupCoverAutoSummary;
            const priceRange =
              groupItems.length > 0
                ? formatPriceRange(
                    groupItems.map((member) => ({ price: member.price, convertedPrice: null })),
                    locale,
                  )
                : null;

            return (
              <div key={`group-${group.id}`} className="ledger-group-cluster" role="rowgroup">
                <div className="ledger-group-header" role="row">
                  <div className="ledger-num t-mono t-verm text-[12px] font-bold" role="cell">
                    §
                  </div>
                  <div className="ledger-group-header-main" role="cell">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="t-label t-verm">{dict.adminGroupTag}</span>
                      <span className="t-display text-[20px] break-words">{group.name}</span>
                      <span className="t-mono t-ink2 text-[12px]">
                        {dict.optionsCount(groupItems.length)}
                        {priceRange !== null ? ` · ${priceRange}` : ''} · {coverSummary}
                      </span>
                    </div>
                  </div>
                  <div className="ledger-group-header-actions" role="cell">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onEditGroup(group)}
                    >
                      {dict.adminEditGroup}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => onDeleteGroup(group)}
                    >
                      {dict.adminDelete}
                    </button>
                  </div>
                </div>

                {groupItems.length > 0 ? (
                  <div className="ledger-group-bracket-wrap">
                    {groupItems.map((member) =>
                      renderItemRow(
                        member,
                        (group.coverImage === null && group.coverItemId === member.id) ||
                          autoCoverItem?.id === member.id,
                      ),
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
