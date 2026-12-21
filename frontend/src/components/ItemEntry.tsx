import { useMemo, useState } from 'react';
import type { PublicItemDto } from '../lib/api';
import {
  deriveAdVisualRecipe,
  type AdPriceStyle,
  type PlacedAd,
} from '../lib/broadsheetPacker';
import { extractSafeShopLink, formatMoney } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import { PlaceholderPlate } from './PlaceholderPlate';
import { Stamp } from './Stamp';

interface ItemEntryProps {
  placement: PlacedAd;
  locale: Locale;
  onSelect: (itemId: string) => void;
}

function renderPriceCallout(
  item: PublicItemDto,
  priceStyle: AdPriceStyle,
  centerBias: boolean,
  locale: Locale,
  anyBudgetLabel: string,
) {
  let inner;
  if (item.price === null) {
    inner = <span className="t-label">{anyBudgetLabel}</span>;
  } else if (item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency) {
    inner = (
      <>
        <span className="price-main">
          ≈{'\u00A0'}
          {formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}
        </span>
        <span className="price-orig">
          ·{'\u00A0'}
          {formatMoney(item.price.amount, item.price.currency, locale)}
        </span>
      </>
    );
  } else {
    inner = (
      <span className="price-main">
        {formatMoney(item.price.amount, item.price.currency, locale)}
      </span>
    );
  }

  if (priceStyle === 'flanked') {
    return <div className="price-wrap price-flanked dim">{inner}</div>;
  }

  const wrapClass = centerBias ? 'price-wrap price-wrap-center dim' : 'price-wrap dim';
  if (priceStyle === 'ink') {
    return (
      <div className={wrapClass}>
        <span className="price-ink-tag">{inner}</span>
      </div>
    );
  }

  return (
    <div className={wrapClass}>
      <span className="price-ticket-box">{inner}</span>
    </div>
  );
}

// DESIGN.md §5.2, §5.4 & §5.6: modular vintage broadsheet display-ad card opening the Catalogue Slip modal.
export function ItemEntry({ placement, locale, onSelect }: ItemEntryProps) {
  const { item, x, y, w, h, layoutVariant, framing } = placement;
  const dict = getDictionary(locale);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const recipe = useMemo(() => deriveAdVisualRecipe(item, w, h), [item, w, h]);
  const taken = item.reservationStatus === 'reserved_by_other';
  const mine = item.reservationStatus === 'reserved_by_me';
  const shopLink = extractSafeShopLink(item.link);
  const firstTag = item.tags[0] ?? dict.noticeKicker;
  const description = item.description.trim();

  const imageUrl = item.image?.url ?? null;
  const showPhotoImg = imageUrl !== null && brokenUrl !== imageUrl;
  const isW3Stacked = recipe.hasPhoto && w === 3 && layoutVariant === 'stacked';
  const isW3Split = recipe.hasPhoto && w === 3 && layoutVariant === 'split';

  const sizeClass = [
    w === 3 ? 'ad-w3' : w === 4 ? 'ad-w4' : '',
    isW3Stacked ? 'ad-w3-stacked' : isW3Split ? 'ad-w3-split' : '',
    h === 3 ? 'ad-h3' : h === 4 ? 'ad-h4' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardClass = [
    'ad-card',
    sizeClass,
    recipe.frame,
    recipe.polarity,
    recipe.archetype === 'poster' ? 'ad-archetype-poster' : '',
    taken ? 'taken' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const stampNode =
    taken || mine ? (
      <Stamp
        itemId={item.id}
        variant={mine ? 'mine' : 'other'}
        label={mine ? dict.yours : dict.taken}
        compact
      />
    ) : null;

  const headerBand = recipe.ribbon ? (
    <div className="ad-ribbon">
      <span className="ad-ribbon-tag">{firstTag}</span>
      {shopLink && w >= 3 ? <span className="ad-ribbon-host">{shopLink.host}</span> : null}
    </div>
  ) : (
    <div className="ad-kicker-row">
      <span className="ad-kicker-tag">§ {firstTag}</span>
      {!recipe.hasPhoto && shopLink ? <span className="ad-kicker-host">{shopLink.host}</span> : null}
    </div>
  );

  const matteColor = showPhotoImg && framing.fit === 'contain' ? framing.matteColor : null;

  // DESIGN.md §5.4: apply hover/taken greyscale filter on .ad-plate-media so contain matte tracks the photo
  // seamlessly while .plate-stamp-wrap remains an unfiltered sibling preserving vivid vermilion stamps.
  const photoPlate = (
    <div className={`ad-plate ${showPhotoImg ? 'has-photo' : ''}`}>
      {showPhotoImg ? (
        <div
          className={matteColor !== null ? 'ad-plate-media is-contain' : 'ad-plate-media'}
          style={matteColor !== null ? { backgroundColor: matteColor } : undefined}
        >
          <img
            src={imageUrl}
            alt={item.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            style={{ objectPosition: framing.objectPosition }}
            onError={() => setBrokenUrl(imageUrl)}
          />
        </div>
      ) : (
        <PlaceholderPlate locale={locale} />
      )}
      {stampNode ? <div className="plate-stamp-wrap">{stampNode}</div> : null}
    </div>
  );

  let cardContent;
  if (!recipe.hasPhoto) {
    // Typographic Display Ad (image === null)
    cardContent = (
      <>
        {headerBand}
        <div className="ad-typo-body">
          <div className="ad-typo-ornament" aria-hidden="true">
            — § —
          </div>
          <h3 className="ad-typo-title dim">{item.name}</h3>
          <div className="ad-typo-rule" aria-hidden="true" />
          {description.length > 0 ? <p className="ad-typo-desc">{description}</p> : null}
          {stampNode ? <div className="ad-typo-stamp-wrap">{stampNode}</div> : null}
        </div>
        <div className="ad-footer">
          {renderPriceCallout(item, recipe.priceStyle, true, locale, dict.anyBudget)}
        </div>
      </>
    );
  } else if (w >= 3 && layoutVariant === 'split') {
    // Horizontal Split Banner (1.5×1 portrait split or 2×1 on desktop; DESIGN.md §5.2)
    cardContent = (
      <>
        {recipe.ribbon ? headerBand : null}
        <div className="ad-horiz-inner">
          <div className="ad-horiz-media">{photoPlate}</div>
          <div className="ad-horiz-copy">
            {!recipe.ribbon ? (
              <div className="ad-kicker-row">
                <span className="ad-kicker-tag">§ {firstTag}</span>
              </div>
            ) : null}
            <h3 className="ad-title dim">{item.name}</h3>
            {description.length > 0 ? <p className="ad-desc">{description}</p> : null}
            <div className="ad-footer">
              {renderPriceCallout(item, recipe.priceStyle, false, locale, dict.anyBudget)}
              {shopLink ? (
                <div className="ad-host-row">
                  <span className="ad-host-text">{shopLink.host} ↗</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </>
    );
  } else if (isW3Stacked) {
    // Top-Plate Stacked Wide Card (1.5×1 landscape mode on desktop; DESIGN.md §4 & §5.2)
    cardContent = (
      <>
        {headerBand}
        {photoPlate}
        <h3 className="ad-title dim">{item.name}</h3>
        {description.length > 0 ? <p className="ad-desc">{description}</p> : null}
        <div className="ad-footer">
          {renderPriceCallout(item, recipe.priceStyle, false, locale, dict.anyBudget)}
          {shopLink && !recipe.ribbon ? (
            <div className="ad-host-row">
              <span className="ad-host-text">{shopLink.host} ↗</span>
            </div>
          ) : null}
        </div>
      </>
    );
  } else if (h >= 3 || recipe.archetype === 'poster') {
    // Tall Column (1×1.5 / 1×2) or Vintage Poster 1×1
    cardContent = (
      <>
        {headerBand}
        <h3 className="ad-title dim">{item.name}</h3>
        {photoPlate}
        {description.length > 0 ? <p className="ad-desc">{description}</p> : null}
        <div className="ad-footer">
          {renderPriceCallout(item, recipe.priceStyle, true, locale, dict.anyBudget)}
          {shopLink && h >= 3 ? (
            <div className="ad-host-row ad-host-row-center">
              <span className="ad-host-text">{shopLink.host} ↗</span>
            </div>
          ) : null}
        </div>
      </>
    );
  } else {
    // Standard 1×1 Broadsheet Catalogue Card
    cardContent = (
      <>
        {headerBand}
        {photoPlate}
        <h3 className="ad-title dim">{item.name}</h3>
        {description.length > 0 ? <p className="ad-desc">{description}</p> : null}
        <div className="ad-footer">
          {renderPriceCallout(item, recipe.priceStyle, false, locale, dict.anyBudget)}
          {shopLink && !recipe.ribbon ? (
            <div className="ad-host-row">
              <span className="ad-host-text">{shopLink.host} ↗</span>
            </div>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <article
      className={cardClass}
      style={{
        gridColumn: `${x + 1} / span ${w}`,
        gridRow: `${y + 1} / span ${h}`,
      }}
    >
      <button type="button" className="ad-hit" onClick={() => onSelect(item.id)}>
        {cardContent}
      </button>
    </article>
  );
}
