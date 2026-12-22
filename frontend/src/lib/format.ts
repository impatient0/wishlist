import type { PublicItemDto } from './api';
import { getDictionary } from './i18n';
import type { Locale } from './prefs';

function intlLocale(locale: Locale): string {
  return locale === 'ru' ? 'ru-RU' : 'en-GB';
}

function formatNumber(amount: number, locale: Locale): string {
  const rounded = Math.round(amount * 100) / 100;
  const hasFraction = rounded % 1 !== 0;
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rounded);
}

// DESIGN.md §3: tabular-nums prices formatted via Intl.NumberFormat for the active locale.
export function formatMoney(amount: number, currency: string, locale: Locale): string {
  const rounded = Math.round(amount * 100) / 100;
  const hasFraction = rounded % 1 !== 0;
  return new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(rounded);
}

function formatCurrencySpan(
  currency: string,
  min: number,
  max: number,
  anyConverted: boolean,
  locale: Locale,
): string {
  const prefix = anyConverted ? '≈\u00A0' : '';
  const roundedMin = Math.round(min * 100) / 100;
  const roundedMax = Math.round(max * 100) / 100;
  if (roundedMin === roundedMax) {
    return `${prefix}${formatMoney(roundedMin, currency, locale)}`;
  }
  if (locale === 'ru') {
    return `${prefix}${formatNumber(roundedMin, locale)} – ${formatMoney(roundedMax, currency, locale)}`;
  }
  return `${prefix}${formatMoney(roundedMin, currency, locale)} – ${formatMoney(roundedMax, currency, locale)}`;
}

// ADR 0009 & DESIGN.md §5.2: format a Choice Card or Group Catalogue Slip price range in RU/EN.
export function formatPriceRange(
  items: readonly Pick<PublicItemDto, 'price' | 'convertedPrice'>[],
  locale: Locale,
): string {
  const dict = getDictionary(locale);
  const byCurrency = new Map<string, { min: number; max: number; anyConverted: boolean }>();
  let pricedCount = 0;

  for (const item of items) {
    if (item.price === null) {
      continue;
    }
    pricedCount += 1;
    const effective = item.convertedPrice ?? item.price;
    const wasConverted =
      item.convertedPrice !== null && item.convertedPrice.currency !== item.price.currency;
    const existing = byCurrency.get(effective.currency);
    if (existing === undefined) {
      byCurrency.set(effective.currency, {
        min: effective.amount,
        max: effective.amount,
        anyConverted: wasConverted,
      });
    } else {
      existing.min = Math.min(existing.min, effective.amount);
      existing.max = Math.max(existing.max, effective.amount);
      existing.anyConverted = existing.anyConverted || wasConverted;
    }
  }

  if (pricedCount === 0) {
    return dict.anyBudget;
  }

  const hasUnpriced = pricedCount < items.length;
  const entries = [...byCurrency.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  if (hasUnpriced) {
    return entries
      .map(([currency, span]) => {
        const prefix = span.anyConverted ? '≈\u00A0' : '';
        return `${dict.from} ${prefix}${formatMoney(span.min, currency, locale)}`;
      })
      .join(' · ');
  }

  return entries
    .map(([currency, span]) =>
      formatCurrencySpan(currency, span.min, span.max, span.anyConverted, locale),
    )
    .join(' · ');
}

export function formatLongDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
    .format(date)
    .replace(/\s?г\.$/, '');
}

export function formatShortDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatItemNumber(index: number): string {
  return `№\u00A0${String(index).padStart(2, '0')}`;
}

export function extractSafeShopLink(rawUrl: string | null): { href: string; host: string } | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return {
      href: parsed.href,
      host: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return null;
  }
}

export function formatBudgetBounds(
  view: { minPrice: number | null; maxPrice: number | null; filterCurrency: string | null },
  locale: Locale,
): string | null {
  if (view.minPrice === null && view.maxPrice === null) {
    return null;
  }
  const dict = getDictionary(locale);
  const formatBound = (value: number): string => {
    if (view.filterCurrency !== null) {
      return formatMoney(value, view.filterCurrency, locale);
    }
    return new Intl.NumberFormat(intlLocale(locale), {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(value);
  };

  const parts: string[] = [];
  if (view.minPrice !== null) {
    parts.push(`${dict.from} ${formatBound(view.minPrice)}`);
  }
  if (view.maxPrice !== null) {
    parts.push(`${dict.upTo} ${formatBound(view.maxPrice)}`);
  }
  return `${dict.budget} · ${parts.join(' ')}`;
}
