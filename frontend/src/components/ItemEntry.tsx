import { useState } from 'react';
import type { PublicItemDto } from '../lib/api';
import { extractSafeShopLink, formatItemNumber, formatMoney } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import { PlaceholderPlate } from './PlaceholderPlate';
import { Stamp } from './Stamp';

interface ItemEntryProps {
  catalogNumber: number;
  item: PublicItemDto;
  locale: Locale;
  isPending: boolean;
  onReserve: (itemId: string) => void;
  onUnreserve: (itemId: string) => void;
}

// DESIGN.md §5.2 & §5.4: public shared-border grid entry with fixed-height action slot.
export function ItemEntry({
  catalogNumber,
  item,
  locale,
  isPending,
  onReserve,
  onUnreserve,
}: ItemEntryProps) {
  const dict = getDictionary(locale);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const taken = item.reservationStatus === 'reserved_by_other';
  const mine = item.reservationStatus === 'reserved_by_me';
  const shopLink = extractSafeShopLink(item.link);
  const imageUrl = item.image?.url ?? null;
  const showPhoto = imageUrl !== null && brokenUrl !== imageUrl;
  const firstTag = item.tags[0] ?? null;

  const renderPrice = () => {
    if (item.price === null) {
      return <span className="t-label t-ink2">{dict.anyBudget}</span>;
    }
    if (item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency) {
      return (
        <>
          <span className="t-mono font-bold text-[16px]">
            ≈ {formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}
          </span>
          <span className="t-mono text-[13px] t-ink2">
            · {formatMoney(item.price.amount, item.price.currency, locale)}
          </span>
        </>
      );
    }
    return (
      <span className="t-mono font-bold text-[16px]">
        {formatMoney(item.price.amount, item.price.currency, locale)}
      </span>
    );
  };

  const mediaContent = showPhoto ? (
    <img
      src={imageUrl}
      alt={item.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBrokenUrl(imageUrl)}
    />
  ) : (
    <PlaceholderPlate catalogNumber={catalogNumber} locale={locale} />
  );

  return (
    <article className={`entry ${taken ? 'taken' : ''}`}>
      <div className="flex items-baseline justify-between gap-2 mb-2">
        <span className="t-mono text-[12px] t-ink2">{formatItemNumber(catalogNumber)}</span>
        {firstTag ? <span className="t-label t-ink2 truncate">{firstTag}</span> : null}
      </div>

      {shopLink ? (
        <a
          href={shopLink.href}
          target="_blank"
          rel="noreferrer noopener"
          className={`photo ${showPhoto ? 'has-photo' : ''}`}
          aria-label={dict.openShop(shopLink.host)}
        >
          {mediaContent}
        </a>
      ) : (
        <div className={`photo ${showPhoto ? 'has-photo' : ''}`}>{mediaContent}</div>
      )}

      <div className="shop-caption t-label t-ink2">
        {shopLink ? (
          <a
            href={shopLink.href}
            target="_blank"
            rel="noreferrer noopener"
            className="link link-plain t-ink2 min-w-0 max-w-full"
          >
            <span className="block truncate">{shopLink.host} ↗</span>
          </a>
        ) : (
          <span aria-hidden="true">{'\u00A0'}</span>
        )}
      </div>

      <h3 className="t-display text-[21px] dim">{item.name}</h3>

      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 dim">
        {renderPrice()}
      </div>

      {item.description.trim().length > 0 ? (
        <p className="text-[15px] t-ink2 mt-2">{item.description}</p>
      ) : null}

      {item.tags.length > 0 ? (
        <div className="text-[12px] font-bold t-ink2 mt-3 tracking-[0.02em]">
          {item.tags.map((tag) => `#${tag}`).join(' · ')}
        </div>
      ) : null}

      <div className="action-slot">
        {taken ? (
          <Stamp itemId={item.id} variant="other" label={dict.taken} />
        ) : mine ? (
          <>
            <Stamp itemId={item.id} variant="mine" label={dict.yours} />
            <div className="mt-3">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isPending}
                onClick={() => onUnreserve(item.id)}
              >
                {isPending ? dict.cancelling : dict.cancel}
              </button>
            </div>
          </>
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
    </article>
  );
}
