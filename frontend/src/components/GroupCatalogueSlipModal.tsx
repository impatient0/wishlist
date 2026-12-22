import { useEffect, useId, useState } from 'react';
import type { PublicItemDto, PublicItemGroupDto } from '../lib/api';
import { extractSafeShopLink, formatMoney, formatPriceRange } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import { getGroupReservationStatus } from '../lib/viewState';
import { PlaceholderPlate } from './PlaceholderPlate';
import { Stamp } from './Stamp';

interface GroupCatalogueSlipModalProps {
  group: PublicItemGroupDto;
  items: readonly PublicItemDto[];
  locale: Locale;
  isMobile: boolean;
  isPending: boolean;
  pendingItemId: string | null;
  backToItemId: string | null;
  expandedOptionId: string | null;
  onToggleExpanded: (itemId: string) => void;
  onBackToPick: () => void;
  onClose: () => void;
  onReserve: (itemId: string) => void;
  onUnreserve: (itemId: string) => void;
}

function getOptionDisplayPrice(
  item: PublicItemDto,
  locale: Locale,
  anyBudgetLabel: string,
): { main: string; orig: string | null } {
  if (item.price === null) {
    return { main: anyBudgetLabel, orig: null };
  }
  if (item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency) {
    return {
      main: `≈\u00A0${formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}`,
      orig: formatMoney(item.price.amount, item.price.currency, locale),
    };
  }
  return {
    main: formatMoney(item.price.amount, item.price.currency, locale),
    orig: null,
  };
}

// ADR 0009 & DESIGN.md §5.10: Group Catalogue Slip modal (desktop inline full details, mobile Classifieds Rows drawer).
export function GroupCatalogueSlipModal({
  group,
  items,
  locale,
  isMobile,
  isPending,
  pendingItemId,
  backToItemId,
  expandedOptionId,
  onToggleExpanded,
  onBackToPick,
  onClose,
  onReserve,
  onUnreserve,
}: GroupCatalogueSlipModalProps) {
  const titleId = useId();
  const drawerPrefix = useId();
  const dict = getDictionary(locale);
  const [brokenUrls, setBrokenUrls] = useState<ReadonlySet<string>>(() => new Set());

  const markBroken = (url: string) => {
    setBrokenUrls((prev) => {
      if (prev.has(url)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isPending]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const groupStatus = getGroupReservationStatus(items);
  const isGroupMine = groupStatus === 'reserved_by_me';
  const isGroupOther = groupStatus === 'reserved_by_other';
  const priceRangeText = formatPriceRange(items, locale);
  const groupDescription = group.description.trim();

  const renderDesktopOptions = () => (
    <div className="group-option-list">
      {items.map((opt, idx) => {
        const isThisMine = opt.reservationStatus === 'reserved_by_me';
        const isMuted = (isGroupMine && !isThisMine) || isGroupOther;
        const isThisPending = isPending && pendingItemId === opt.id;
        const price = getOptionDisplayPrice(opt, locale, dict.anyBudget);
        const shopLink = extractSafeShopLink(opt.link);
        const description = opt.description.trim();
        const imageUrl = opt.image?.url ?? null;
        const showPhotoImg = imageUrl !== null && !brokenUrls.has(imageUrl);

        const optClass = [
          'group-option',
          isThisMine ? 'group-option-mine' : '',
          isMuted ? 'group-option-muted' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <div key={opt.id} className={optClass}>
            <div className="opt-top-grid">
              <div className="opt-photo">
                {showPhotoImg ? (
                  <img
                    src={imageUrl}
                    alt={opt.name}
                    referrerPolicy="no-referrer"
                    onError={() => markBroken(imageUrl)}
                  />
                ) : (
                  <PlaceholderPlate locale={locale} />
                )}
              </div>

              <div className="min-w-0">
                <div className="opt-head-line">
                  <span className="opt-num">{dict.optionLabel(idx + 1)}</span>
                  {isThisMine ? <span className="opt-badge-mine">{dict.yours}</span> : null}
                  {isGroupMine && !isThisMine ? (
                    <span className="opt-badge-unavail">{dict.unavailableSibling}</span>
                  ) : null}
                  {isGroupOther ? (
                    <span className="opt-badge-unavail">{dict.unavailableOther}</span>
                  ) : null}
                </div>
                <h3 className="opt-title">{opt.name}</h3>
                {description.length > 0 ? <p className="opt-desc">{description}</p> : null}
                {opt.tags.length > 0 ? (
                  <div className="slip-tags mt-1.5">
                    {opt.tags.map((tag) => `#${tag}`).join(' · ')}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="opt-actions-row">
              <div className="opt-price-group">
                <span className="t-mono font-bold text-[16px]">{price.main}</span>
                {price.orig !== null ? (
                  <span className="t-mono t-ink2 text-[12.5px]">· {price.orig}</span>
                ) : null}
                {shopLink ? (
                  <a
                    href={shopLink.href}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="btn btn-secondary btn-sm"
                    aria-label={dict.openShop(shopLink.host)}
                  >
                    {shopLink.host} ↗
                  </a>
                ) : null}
              </div>

              {!isGroupOther ? (
                <div>
                  {isThisMine ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isPending}
                      onClick={() => onUnreserve(opt.id)}
                    >
                      {isThisPending ? dict.cancelling : dict.cancel}
                    </button>
                  ) : isGroupMine ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isPending}
                      onClick={() => onReserve(opt.id)}
                    >
                      {isThisPending ? dict.switching : dict.switchOption}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isPending}
                      onClick={() => onReserve(opt.id)}
                    >
                      {isThisPending ? dict.reserving : dict.reserve}
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderMobileClassifieds = () => (
    <div className="cl-list">
      {items.map((opt) => {
        const isThisMine = opt.reservationStatus === 'reserved_by_me';
        const isMuted = (isGroupMine && !isThisMine) || isGroupOther;
        const expanded = expandedOptionId === opt.id;
        const isThisPending = isPending && pendingItemId === opt.id;
        const price = getOptionDisplayPrice(opt, locale, dict.anyBudget);
        const shopLink = extractSafeShopLink(opt.link);
        const description = opt.description.trim();
        const imageUrl = opt.image?.url ?? null;
        const showPhotoImg = imageUrl !== null && !brokenUrls.has(imageUrl);
        const drawerId = `${drawerPrefix}-${opt.id}`;

        const subParts: string[] = [];
        if (shopLink !== null) {
          subParts.push(shopLink.host);
        }
        if (opt.tags.length > 0) {
          subParts.push(`#${opt.tags[0]!}`);
        }

        const itemClass = [
          'cl-item',
          isThisMine ? 'cl-item-mine' : '',
          isMuted ? 'cl-item-muted' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <div key={opt.id} className={itemClass}>
            <button
              type="button"
              className="cl-row"
              aria-expanded={expanded}
              aria-controls={drawerId}
              onClick={() => onToggleExpanded(opt.id)}
            >
              <div className="row-thumb">
                {showPhotoImg ? (
                  <img
                    src={imageUrl}
                    alt={opt.name}
                    referrerPolicy="no-referrer"
                    onError={() => markBroken(imageUrl)}
                  />
                ) : (
                  <PlaceholderPlate locale={locale} />
                )}
              </div>

              <div className="cl-main">
                <h3 className="cl-title">{opt.name}</h3>
                {subParts.length > 0 ? (
                  <div className="cl-sub">{subParts.join(' · ')}</div>
                ) : null}
              </div>

              <div className="cl-right">
                <span className="t-mono cl-price">{price.main}</span>
                <div className="cl-status-line">
                  {isThisMine ? (
                    <span className="row-stamp-tag t-verm">{dict.yoursShort}</span>
                  ) : isGroupOther ? (
                    <span className="row-stamp-tag t-ink2">{dict.takenShort}</span>
                  ) : isGroupMine ? (
                    <span className="row-stamp-tag t-ink2">{dict.coveredShort}</span>
                  ) : null}
                  <span className="cl-chev" aria-hidden="true">
                    ▾
                  </span>
                </div>
              </div>
            </button>

            {expanded ? (
              <div id={drawerId} className="cl-drawer">
                {imageUrl !== null ? (
                  <div className="cl-drawer-photo">
                    {showPhotoImg ? (
                      <img
                        src={imageUrl}
                        alt={opt.name}
                        referrerPolicy="no-referrer"
                        onError={() => markBroken(imageUrl)}
                      />
                    ) : (
                      <PlaceholderPlate locale={locale} />
                    )}
                  </div>
                ) : null}

                <div className="cl-drawer-meta-bar">
                  <div className="min-w-0">
                    <span className="t-mono font-bold text-[15px]">{price.main}</span>
                    {price.orig !== null ? (
                      <span className="t-mono t-ink2 text-[12px] ml-1.5">· {price.orig}</span>
                    ) : null}
                  </div>
                  {shopLink ? (
                    <a
                      href={shopLink.href}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="btn btn-secondary btn-sm"
                      aria-label={dict.openShop(shopLink.host)}
                    >
                      {shopLink.host} ↗
                    </a>
                  ) : null}
                </div>

                {description.length > 0 ? <p className="cl-drawer-desc">{description}</p> : null}

                {opt.tags.length > 0 ? (
                  <div className="cl-drawer-tags">
                    {opt.tags.map((tag) => `#${tag}`).join(' · ')}
                  </div>
                ) : null}

                {!isGroupOther ? (
                  <div className="cl-drawer-actions">
                    {isThisMine ? (
                      <button
                        type="button"
                        className="btn btn-secondary w-full"
                        disabled={isPending}
                        onClick={() => onUnreserve(opt.id)}
                      >
                        {isThisPending ? dict.cancelling : dict.cancel}
                      </button>
                    ) : isGroupMine ? (
                      <button
                        type="button"
                        className="btn btn-secondary w-full"
                        disabled={isPending}
                        onClick={() => onReserve(opt.id)}
                      >
                        {isThisPending ? dict.switching : dict.switchOption}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary w-full"
                        disabled={isPending}
                        onClick={() => onReserve(opt.id)}
                      >
                        {isThisPending ? dict.reserving : dict.reserve}
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div
      className="slip-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isPending) {
          onClose();
        }
      }}
    >
      <div
        className={`modal-slip modal-slip-group ${isGroupOther ? 'taken' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="slip-head">
          <div className="slip-head-row">
            <div className="min-w-0">
              <div className="slip-group-meta">
                {backToItemId !== null ? (
                  <button
                    type="button"
                    className="link-btn"
                    disabled={isPending}
                    onClick={onBackToPick}
                  >
                    {dict.backToPick}
                  </button>
                ) : null}
                <span className="t-label t-ink2">
                  {`${dict.optionsCount(items.length)} · ${priceRangeText}`}
                </span>
              </div>
              <h2 id={titleId} className="slip-title">
                {group.name}
              </h2>
              {groupDescription.length > 0 ? (
                <p className="slip-group-note">{groupDescription}</p>
              ) : null}
            </div>
            <button
              type="button"
              className="modal-close slip-close"
              disabled={isPending}
              onClick={onClose}
              aria-label={dict.close}
            >
              ✕
            </button>
          </div>
          <div className="oxford mt-2.5" />
        </div>

        <div className="slip-body">
          {isMobile ? renderMobileClassifieds() : renderDesktopOptions()}
        </div>

        {isGroupOther ? (
          <div className="slip-footer">
            <Stamp itemId={group.id} variant="other" label={dict.taken} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
