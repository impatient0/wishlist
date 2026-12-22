import { describe, expect, it } from 'vitest';
import {
  extractSafeShopLink,
  formatBudgetBounds,
  formatDateTime,
  formatItemNumber,
  formatLongDate,
  formatMoney,
  formatPriceRange,
  formatShortDate,
} from './format';

describe('formatting helpers', () => {
  it('formats tabular prices with locale rules and NBSP before ₽ and inside digit groups', () => {
    expect(formatMoney(12000, 'RUB', 'ru')).toBe('12\u00A0000\u00A0₽');
    expect(formatMoney(2650.5, 'RUB', 'ru')).toBe('2\u00A0650,50\u00A0₽');
    expect(formatMoney(125.4, 'USD', 'ru')).toBe('125,40\u00A0$');
    expect(formatMoney(78, 'EUR', 'ru')).toBe('78\u00A0€');

    expect(formatMoney(12000, 'RUB', 'en')).toBe('₽12,000');
    expect(formatMoney(125.4, 'USD', 'en')).toBe('$125.40');
    expect(formatMoney(78, 'EUR', 'en')).toBe('€78');
  });

  it('formats localized dates and item numbers', () => {
    const sample = new Date('2026-12-20T12:00:00Z');
    expect(formatLongDate(sample, 'ru')).toBe('20 декабря 2026');
    expect(formatLongDate(sample, 'en')).toBe('20 December 2026');

    expect(formatItemNumber(1)).toBe('№\u00A001');
    expect(formatItemNumber(12)).toBe('№\u00A012');
  });

  it('accepts only http/https outbound shop URLs and strips leading www.', () => {
    expect(extractSafeShopLink('https://www.example.com/item?id=1')).toEqual({
      href: 'https://www.example.com/item?id=1',
      host: 'example.com',
    });
    expect(extractSafeShopLink('http://shop.example.org/p')).toEqual({
      href: 'http://shop.example.org/p',
      host: 'shop.example.org',
    });
    expect(extractSafeShopLink('javascript:alert(1)')).toBeNull();
    expect(extractSafeShopLink('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(extractSafeShopLink('not a url')).toBeNull();
    expect(extractSafeShopLink(null)).toBeNull();
  });

  it('formats optional min/max budget bounds cleanly', () => {
    expect(
      formatBudgetBounds({ minPrice: null, maxPrice: null, filterCurrency: null }, 'ru'),
    ).toBeNull();
    expect(
      formatBudgetBounds({ minPrice: null, maxPrice: 3000, filterCurrency: 'RUB' }, 'ru'),
    ).toBe('Бюджет · до 3\u00A0000\u00A0₽');
    expect(
      formatBudgetBounds({ minPrice: 20, maxPrice: 80, filterCurrency: 'EUR' }, 'en'),
    ).toBe('Budget · from €20 up to €80');
    expect(
      formatBudgetBounds({ minPrice: 1000, maxPrice: null, filterCurrency: null }, 'en'),
    ).toBe('Budget · from 1,000');
  });

  it('formats short dates and timestamps safely with fallback for invalid strings', () => {
    expect(formatShortDate('2026-12-20T12:00:00.000Z', 'ru')).toBe('20.12.2026');
    expect(formatShortDate('2026-12-20T12:00:00.000Z', 'en')).toBe('20/12/2026');
    expect(formatShortDate('not-a-date', 'en')).toBe('not-a-date');

    expect(formatDateTime('2026-12-20T12:30:00.000Z', 'ru')).toMatch(/20\.12\.2026/);
    expect(formatDateTime('bad', 'ru')).toBe('bad');
  });

  it('formats group price ranges cleanly across RU and EN locales', () => {
    const usdRange = [
      { price: { amount: 210, currency: 'USD' }, convertedPrice: null },
      { price: { amount: 495, currency: 'USD' }, convertedPrice: null },
    ];
    expect(formatPriceRange(usdRange, 'en')).toBe('$210 – $495');
    expect(formatPriceRange(usdRange, 'ru')).toBe('210 – 495\u00A0$');

    const equalPrices = [
      { price: { amount: 340, currency: 'USD' }, convertedPrice: null },
      { price: { amount: 340, currency: 'USD' }, convertedPrice: null },
    ];
    expect(formatPriceRange(equalPrices, 'en')).toBe('$340');
    expect(formatPriceRange(equalPrices, 'ru')).toBe('340\u00A0$');

    const convertedRange = [
      {
        price: { amount: 210, currency: 'USD' },
        convertedPrice: { amount: 19320, currency: 'RUB' },
      },
      {
        price: { amount: 495, currency: 'USD' },
        convertedPrice: { amount: 45540, currency: 'RUB' },
      },
    ];
    expect(formatPriceRange(convertedRange, 'ru')).toBe('≈\u00A019\u00A0320 – 45\u00A0540\u00A0₽');
    expect(formatPriceRange(convertedRange, 'en')).toBe('≈\u00A0₽19,320 – ₽45,540');

    const sameDisplayCurrency = [
      {
        price: { amount: 210, currency: 'USD' },
        convertedPrice: { amount: 210, currency: 'USD' },
      },
      {
        price: { amount: 495, currency: 'USD' },
        convertedPrice: { amount: 495, currency: 'USD' },
      },
    ];
    expect(formatPriceRange(sameDisplayCurrency, 'en')).toBe('$210 – $495');

    const withUnpriced = [
      { price: { amount: 210, currency: 'USD' }, convertedPrice: null },
      { price: null, convertedPrice: null },
    ];
    expect(formatPriceRange(withUnpriced, 'ru')).toBe('от 210\u00A0$');
    expect(formatPriceRange(withUnpriced, 'en')).toBe('from $210');

    const allUnpriced = [
      { price: null, convertedPrice: null },
      { price: null, convertedPrice: null },
    ];
    expect(formatPriceRange(allUnpriced, 'ru')).toBe('Любой бюджет');
    expect(formatPriceRange(allUnpriced, 'en')).toBe('Any budget');

    const mixedOrig = [
      { price: { amount: 12000, currency: 'RUB' }, convertedPrice: null },
      { price: { amount: 210, currency: 'USD' }, convertedPrice: null },
    ];
    expect(formatPriceRange(mixedOrig, 'en')).toBe('₽12,000 · $210');
    expect(formatPriceRange(mixedOrig, 'ru')).toBe('12\u00A0000\u00A0₽ · 210\u00A0$');
  });
});
