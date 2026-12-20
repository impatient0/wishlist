import { describe, expect, it } from 'vitest';
import {
  extractSafeShopLink,
  formatBudgetBounds,
  formatDateTime,
  formatItemNumber,
  formatLongDate,
  formatMoney,
  formatShortDate,
  quote,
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

  it('formats localized dates, item numbers, and typographic quotes', () => {
    const sample = new Date('2026-12-20T12:00:00Z');
    expect(formatLongDate(sample, 'ru')).toBe('20 декабря 2026');
    expect(formatLongDate(sample, 'en')).toBe('20 December 2026');

    expect(formatItemNumber(1)).toBe('№\u00A001');
    expect(formatItemNumber(12)).toBe('№\u00A012');

    expect(quote('Задача трёх тел', 'ru')).toBe('«Задача трёх тел»');
    expect(quote('Three-Body Problem', 'en')).toBe('“Three-Body Problem”');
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
});
