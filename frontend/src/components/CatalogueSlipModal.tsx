import { useEffect, useId, useState } from 'react';
import type { PublicItemDto } from '../lib/api';
import { extractSafeShopLink, formatMoney } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import { PlaceholderPlate } from './PlaceholderPlate';
import { Stamp } from './Stamp';

interface CatalogueSlipModalProps {
  item: PublicItemDto;
  locale: Locale;
  isPending: boolean;
  onClose: () => void;
  onReserve: (itemId: string) => void;
  onUnreserve: (itemId: string) => void;
  // Provided only when a reserved_by_me item belongs to a group with >= 2 visible options (ADR 0009, DESIGN.md §5.10).
  onPickAnother?: () => void;
}

// DESIGN.md §5.10: adaptive Catalogue Slip modal (centred desktop slip on >= 640px, docked bottom editorial sheet on < 640px).
export function CatalogueSlipModal({
  item,
  locale,
  isPending,
  onClose,
  onReserve,
  onUnreserve,
  onPickAnother,
}: CatalogueSlipModalProps) {
  const titleId = useId();
  const dict = getDictionary(locale);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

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

  const taken = item.reservationStatus === 'reserved_by_other';
  const mine = item.reservationStatus === 'reserved_by_me';
  const isSiblingClaimed = item.reservationStatus === 'reserved_by_me_sibling';
  const shopLink = extractSafeShopLink(item.link);
  const kicker =
    item.tags.length > 0 ? item.tags.slice(0, 3).map((tag) => `#${tag}`).join(' · ') : dict.noticeKicker;
  const imageUrl = item.image?.url ?? null;
  const showPhotoImg = imageUrl !== null && brokenUrl !== imageUrl;
  const description = item.description.trim();

  const renderPrice = () => {
    if (item.price === null) {
      return <span className="t-label t-ink2">{dict.anyBudget}</span>;
    }
    if (item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency) {
      return (
        <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="t-mono font-bold text-[17px]">
            ≈{'\u00A0'}
            {formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}
          </span>
          <span className="t-mono t-ink2 text-[13px]">
            ·{'\u00A0'}
            {formatMoney(item.price.amount, item.price.currency, locale)}
          </span>
        </span>
      );
    }
    return (
      <span className="t-mono font-bold text-[17px]">
        {formatMoney(item.price.amount, item.price.currency, locale)}
      </span>
    );
  };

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
        className={`modal-slip ${taken ? 'taken' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="slip-head">
          <div className="slip-head-row">
            <div className="min-w-0">
              <p className="t-label t-ink2 mb-1 truncate">{kicker}</p>
              <h2 id={titleId} className="slip-title">
                {item.name}
              </h2>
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
          {imageUrl !== null ? (
            <div className="slip-photo-frame">
              {showPhotoImg ? (
                <img
                  src={imageUrl}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  onError={() => setBrokenUrl(imageUrl)}
                />
              ) : (
                <PlaceholderPlate locale={locale} />
              )}
            </div>
          ) : null}

          <div className="slip-price-bar">
            <div className="min-w-0">{renderPrice()}</div>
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

          {description.length > 0 ? <p className="slip-desc">{description}</p> : null}

          {item.tags.length > 0 ? (
            <div className="slip-tags">{item.tags.map((tag) => `#${tag}`).join(' · ')}</div>
          ) : null}
        </div>

        <div className="slip-footer">
          {taken ? (
            <Stamp itemId={item.id} variant="other" label={dict.taken} />
          ) : mine && onPickAnother ? (
            <div className="slip-footer-pair">
              <button
                type="button"
                className="btn btn-primary"
                disabled={isPending}
                onClick={onPickAnother}
              >
                {dict.pickAnother}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={isPending}
                onClick={() => onUnreserve(item.id)}
              >
                {isPending ? dict.cancelling : dict.cancel}
              </button>
            </div>
          ) : mine ? (
            <button
              type="button"
              className="btn btn-secondary w-full"
              disabled={isPending}
              onClick={() => onUnreserve(item.id)}
            >
              {isPending ? dict.cancelling : dict.cancel}
            </button>
          ) : isSiblingClaimed ? (
            <div className="slip-sibling-footer">
              <span className="opt-badge-unavail">{dict.unavailableSibling}</span>
              <button
                type="button"
                className="btn btn-secondary w-full"
                disabled={isPending}
                onClick={() => onReserve(item.id)}
              >
                {isPending ? dict.switching : dict.switchOption}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={isPending}
              onClick={() => onReserve(item.id)}
            >
              {isPending ? dict.reserving : dict.reserve}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
