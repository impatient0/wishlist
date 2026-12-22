import { useMemo, useState } from 'react';
import type { PublicItemDto } from '../lib/api';
import {
  deriveAdVisualRecipe,
  type AdPriceStyle,
  type PlacedAd,
} from '../lib/broadsheetPacker';
import { extractSafeShopLink, formatMoney, formatPriceRange } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import type { BroadsheetEntry, GroupBroadsheetEntry } from '../lib/viewState';
import { PlaceholderPlate } from './PlaceholderPlate';
import { Stamp } from './Stamp';

interface ItemEntryProps {
  placement: PlacedAd;
  locale: Locale;
  onSelect: (entry: BroadsheetEntry) => void;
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

function formatCornerPrice(item: PublicItemDto, locale: Locale): string | null {
  if (item.price === null) {
    return null;
  }
  if (item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency) {
    return `≈\u00A0${formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}`;
  }
  return formatMoney(item.price.amount, item.price.currency, locale);
}

function ChoiceCardEntry({
  entry,
  placement,
  locale,
  onSelect,
}: {
  entry: GroupBroadsheetEntry;
  placement: PlacedAd;
  locale: Locale;
  onSelect: (entry: BroadsheetEntry) => void;
}) {
  const { x, y, w, h, layoutVariant, framing } = placement;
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

  const { group, items, cover, tags, reservationStatus } = entry;
  const taken = reservationStatus === 'reserved_by_other';
  const mine = reservationStatus === 'reserved_by_me';
  const firstTag = tags[0] ?? dict.noticeKicker;
  const description = group.description.trim();
  const priceRangeText = formatPriceRange(items, locale);
  const isStrip = cover.mode === 'strip';
  const isTypo = cover.mode === 'typo';
  const isSplitSingleCover = cover.mode === 'single-cover' && w >= 3 && layoutVariant === 'split';
  const isW3Stacked = cover.mode === 'single-cover' && w === 3 && layoutVariant === 'stacked';

  const sizeClass = [
    w === 3 ? 'entry-w3' : w === 4 ? 'entry-w4' : '',
    isW3Stacked ? 'entry-w3-stacked' : isSplitSingleCover && w === 3 ? 'entry-w3-split' : '',
    h === 3 ? 'entry-h3' : h === 4 ? 'entry-h4' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardClass = [
    'entry-card',
    'entry-choice-card',
    isStrip ? 'entry-choice-strip' : '',
    sizeClass,
    'frame-double',
    'pol-paper',
    taken ? 'taken' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const headerBand = (
    <div className="entry-ribbon">
      <span className="entry-ribbon-tag">§ {firstTag}</span>
      <span className="entry-ribbon-count">{dict.optionsCount(items.length)}</span>
    </div>
  );

  const stampNode =
    taken || mine ? (
      <Stamp
        itemId={group.id}
        variant={mine ? 'mine' : 'other'}
        label={mine ? dict.yours : dict.taken}
        compact
        backed={false}
      />
    ) : null;

  const priceTag = (
    <span className="price-ink-tag dim">
      <span className="price-main">{priceRangeText}</span>
    </span>
  );

  let cardContent;
  if (isTypo) {
    cardContent = (
      <>
        {headerBand}
        <div className="entry-typo-body">
          <div className="entry-typo-ornament" aria-hidden="true">
            — § —
          </div>
          <h3 className="entry-typo-title dim">{group.name}</h3>
          <div className="entry-typo-rule" aria-hidden="true" />
          {description.length > 0 ? <p className="entry-typo-desc">{description}</p> : null}
        </div>
        <div className="entry-footer">
          <div className="price-wrap price-wrap-center dim">{priceTag}</div>
        </div>
      </>
    );
  } else if (isStrip) {
    // DESIGN.md §5.2: horizontal ruled strip on desktop (w >= 3) and vertical ruled strip inside mobile 2×3 (w === 2).
    const stripClass = w >= 3 ? 'specimen-strip' : 'specimen-strip-vertical';
    cardContent = (
      <>
        {headerBand}
        <div className="entry-plate has-photo">
          <div className="entry-plate-media">
            <div className={stripClass}>
              {cover.items.map((opt) => {
                const url = opt.image?.url ?? null;
                const showImg = url !== null && !brokenUrls.has(url);
                const cornerPrice = formatCornerPrice(opt, locale);
                return (
                  <div key={opt.id} className="specimen-cell">
                    {showImg ? (
                      <img
                        src={url}
                        alt={opt.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => markBroken(url)}
                      />
                    ) : (
                      <PlaceholderPlate locale={locale} />
                    )}
                    {cornerPrice !== null ? (
                      <span className="specimen-price-tag">{cornerPrice}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <h3 className="entry-title dim">{group.name}</h3>
        {w >= 3 && description.length > 0 ? <p className="entry-desc">{description}</p> : null}
        <div className="entry-footer">
          {priceTag}
          {w >= 3 ? <span className="entry-host-text">{dict.pickOneHint}</span> : null}
        </div>
      </>
    );
  } else {
    const imageUrl = cover.image.url;
    const showPhotoImg = !brokenUrls.has(imageUrl);
    const matteColor = showPhotoImg && framing.fit === 'contain' ? framing.matteColor : null;
    const singlePlate = (
      <div className={`entry-plate ${showPhotoImg ? 'has-photo' : ''}`}>
        {showPhotoImg ? (
          <div
            className={matteColor !== null ? 'entry-plate-media is-contain' : 'entry-plate-media'}
            style={matteColor !== null ? { backgroundColor: matteColor } : undefined}
          >
            <img
              src={imageUrl}
              alt={group.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              style={{ objectPosition: framing.objectPosition }}
              onError={() => markBroken(imageUrl)}
            />
          </div>
        ) : (
          <PlaceholderPlate locale={locale} />
        )}
      </div>
    );

    if (isSplitSingleCover) {
      cardContent = (
        <>
          {headerBand}
          <div className="entry-horiz-inner">
            <div className="entry-horiz-media">{singlePlate}</div>
            <div className="entry-horiz-copy">
              <h3 className="entry-title dim">{group.name}</h3>
              {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
              <div className="entry-footer">
                <div className="price-wrap dim">{priceTag}</div>
                <div className="entry-host-row">
                  <span className="entry-host-text">{dict.pickOneHint}</span>
                </div>
              </div>
            </div>
          </div>
        </>
      );
    } else {
      cardContent = (
        <>
          {headerBand}
          {singlePlate}
          <h3 className="entry-title dim">{group.name}</h3>
          {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
          <div className="entry-footer">
            <div className={h >= 3 ? 'price-wrap price-wrap-center dim' : 'price-wrap dim'}>
              {priceTag}
            </div>
            {w >= 3 ? (
              <div className={h >= 3 ? 'entry-host-row entry-host-row-center' : 'entry-host-row'}>
                <span className="entry-host-text">{dict.pickOneHint}</span>
              </div>
            ) : null}
          </div>
        </>
      );
    }
  }

  return (
    <article
      className={cardClass}
      style={{
        gridColumn: `${x + 1} / span ${w}`,
        gridRow: `${y + 1} / span ${h}`,
      }}
    >
      <button type="button" className="entry-hit" onClick={() => onSelect(entry)}>
        {cardContent}
      </button>
      {stampNode ? <div className="card-stamp-wrap">{stampNode}</div> : null}
    </article>
  );
}

// DESIGN.md §5.2, §5.4 & §5.6: modular vintage broadsheet display-ad card or Choice Card opening the Catalogue Slip modal.
export function ItemEntry({ placement, locale, onSelect }: ItemEntryProps) {
  const { entry, x, y, w, h, layoutVariant, framing } = placement;
  const dict = getDictionary(locale);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  const singleItem = entry.kind === 'single' ? entry.item : null;
  const recipe = useMemo(
    () => (singleItem !== null ? deriveAdVisualRecipe(singleItem, w, h) : null),
    [singleItem, w, h],
  );

  if (entry.kind === 'group') {
    return (
      <ChoiceCardEntry
        entry={entry}
        placement={placement}
        locale={locale}
        onSelect={onSelect}
      />
    );
  }

  const item = entry.item;
  const activeRecipe = recipe!;
  const isSiblingClaimed = item.reservationStatus === 'reserved_by_me_sibling';
  const taken = item.reservationStatus === 'reserved_by_other' || isSiblingClaimed;
  const mine = item.reservationStatus === 'reserved_by_me';
  const shopLink = extractSafeShopLink(item.link);
  const firstTag = item.tags[0] ?? dict.noticeKicker;
  const description = item.description.trim();

  const imageUrl = item.image?.url ?? null;
  const showPhotoImg = imageUrl !== null && brokenUrl !== imageUrl;
  const isW3Stacked = activeRecipe.hasPhoto && w === 3 && layoutVariant === 'stacked';
  const isW3Split = activeRecipe.hasPhoto && w === 3 && layoutVariant === 'split';

  const sizeClass = [
    w === 3 ? 'entry-w3' : w === 4 ? 'entry-w4' : '',
    isW3Stacked ? 'entry-w3-stacked' : isW3Split ? 'entry-w3-split' : '',
    h === 3 ? 'entry-h3' : h === 4 ? 'entry-h4' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const cardClass = [
    'entry-card',
    sizeClass,
    activeRecipe.frame,
    activeRecipe.polarity,
    activeRecipe.archetype === 'poster' ? 'entry-archetype-poster' : '',
    taken ? 'taken' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const stampNode =
    taken || mine ? (
      <Stamp
        itemId={item.id}
        variant={mine ? 'mine' : 'other'}
        label={mine ? dict.yours : isSiblingClaimed ? dict.coveredShort : dict.taken}
        compact
        backed={activeRecipe.polarity === 'pol-ink'}
      />
    ) : null;

  const headerBand = activeRecipe.ribbon ? (
    <div className="entry-ribbon">
      <span className="entry-ribbon-tag">{firstTag}</span>
      {shopLink && w >= 3 ? <span className="entry-ribbon-host">{shopLink.host}</span> : null}
    </div>
  ) : (
    <div className="entry-kicker-row">
      <span className="entry-kicker-tag">§ {firstTag}</span>
      {!activeRecipe.hasPhoto && shopLink ? (
        <span className="entry-kicker-host">{shopLink.host}</span>
      ) : null}
    </div>
  );

  const matteColor = showPhotoImg && framing.fit === 'contain' ? framing.matteColor : null;

  // DESIGN.md §5.4 & §5.6: apply hover/taken greyscale filter on .entry-plate-media so contain matte tracks the photo
  // seamlessly while .card-stamp-wrap sits outside .entry-hit at card level, preserving vivid vermilion stamps.
  const photoPlate = (
    <div className={`entry-plate ${showPhotoImg ? 'has-photo' : ''}`}>
      {showPhotoImg ? (
        <div
          className={matteColor !== null ? 'entry-plate-media is-contain' : 'entry-plate-media'}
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
    </div>
  );

  let cardContent;
  if (!activeRecipe.hasPhoto) {
    // Typographic Display Ad (image === null)
    cardContent = (
      <>
        {headerBand}
        <div className="entry-typo-body">
          <div className="entry-typo-ornament" aria-hidden="true">
            — § —
          </div>
          <h3 className="entry-typo-title dim">{item.name}</h3>
          <div className="entry-typo-rule" aria-hidden="true" />
          {description.length > 0 ? <p className="entry-typo-desc">{description}</p> : null}
        </div>
        <div className="entry-footer">
          {renderPriceCallout(item, activeRecipe.priceStyle, true, locale, dict.anyBudget)}
        </div>
      </>
    );
  } else if (w >= 3 && layoutVariant === 'split') {
    // Horizontal Split Banner (1.5×1 portrait split or 2×1 on desktop; DESIGN.md §5.2)
    cardContent = (
      <>
        {activeRecipe.ribbon ? headerBand : null}
        <div className="entry-horiz-inner">
          <div className="entry-horiz-media">{photoPlate}</div>
          <div className="entry-horiz-copy">
            {!activeRecipe.ribbon ? (
              <div className="entry-kicker-row">
                <span className="entry-kicker-tag">§ {firstTag}</span>
              </div>
            ) : null}
            <h3 className="entry-title dim">{item.name}</h3>
            {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
            <div className="entry-footer">
              {renderPriceCallout(item, activeRecipe.priceStyle, false, locale, dict.anyBudget)}
              {shopLink ? (
                <div className="entry-host-row">
                  <span className="entry-host-text">{shopLink.host} ↗</span>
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
        <h3 className="entry-title dim">{item.name}</h3>
        {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
        <div className="entry-footer">
          {renderPriceCallout(item, activeRecipe.priceStyle, false, locale, dict.anyBudget)}
          {shopLink && !activeRecipe.ribbon ? (
            <div className="entry-host-row">
              <span className="entry-host-text">{shopLink.host} ↗</span>
            </div>
          ) : null}
        </div>
      </>
    );
  } else if (h >= 3 || activeRecipe.archetype === 'poster') {
    // Tall Column (1×1.5 / 1×2) or Vintage Poster 1×1
    cardContent = (
      <>
        {headerBand}
        <h3 className="entry-title dim">{item.name}</h3>
        {photoPlate}
        {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
        <div className="entry-footer">
          {renderPriceCallout(item, activeRecipe.priceStyle, true, locale, dict.anyBudget)}
          {shopLink && h >= 3 ? (
            <div className="entry-host-row entry-host-row-center">
              <span className="entry-host-text">{shopLink.host} ↗</span>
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
        <h3 className="entry-title dim">{item.name}</h3>
        {description.length > 0 ? <p className="entry-desc">{description}</p> : null}
        <div className="entry-footer">
          {renderPriceCallout(item, activeRecipe.priceStyle, false, locale, dict.anyBudget)}
          {shopLink && !activeRecipe.ribbon ? (
            <div className="entry-host-row">
              <span className="entry-host-text">{shopLink.host} ↗</span>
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
      <button type="button" className="entry-hit" onClick={() => onSelect(entry)}>
        {cardContent}
      </button>
      {stampNode ? <div className="card-stamp-wrap">{stampNode}</div> : null}
    </article>
  );
}
