import { describe, expect, it } from 'vitest';
import { DICTIONARIES, getDictionary, pluralRu } from './i18n';

describe('localization dictionary', () => {
  it('handles Russian pluralization across 1, 2-4, 5-20, 21, and 111', () => {
    const p = (n: number) => pluralRu(n, 'позиция', 'позиции', 'позиций');
    expect(p(0)).toBe('позиций');
    expect(p(1)).toBe('позиция');
    expect(p(2)).toBe('позиции');
    expect(p(4)).toBe('позиции');
    expect(p(5)).toBe('позиций');
    expect(p(11)).toBe('позиций');
    expect(p(14)).toBe('позиций');
    expect(p(21)).toBe('позиция');
    expect(p(22)).toBe('позиции');
    expect(p(111)).toBe('позиций');
  });

  it('maintains identical keys across Russian and English dictionaries', () => {
    expect(Object.keys(DICTIONARIES.ru).sort()).toEqual(Object.keys(DICTIONARIES.en).sort());
  });

  it('omits the unused recDone key and keeps recDoneCount formatted in both locales', () => {
    expect('recDone' in DICTIONARIES.ru).toBe(false);
    expect('recDone' in DICTIONARIES.en).toBe(false);
    expect(getDictionary('ru').recDoneCount(2)).toBe('БРОНИ ВОССТАНОВЛЕНЫ · 2\u00A0ПОЗИЦИИ');
    expect(getDictionary('en').recDoneCount(1)).toBe('RESERVATIONS RESTORED · 1\u00A0ITEM');
  });

  it('keeps visitor colophon copy free of FX provider names and technical jargon', () => {
    for (const locale of ['ru', 'en'] as const) {
      const dict = getDictionary(locale);
      const combined = `${dict.colophon} ${dict.typeset} ${dict.approx}`.toLowerCase();
      expect(combined).not.toMatch(/open\.er-api|cbr|x-robots|referrer-policy|fxupdatedat/);
    }
  });

  it('stores bare error copy without leading ☞ prefixes in both locales', () => {
    for (const locale of ['ru', 'en'] as const) {
      const dict = getDictionary(locale);
      for (const [key, value] of Object.entries(dict)) {
        if (typeof value === 'string') {
          expect(value, `${locale}.${key}`).not.toMatch(/^\s*☞/);
        }
      }
      expect(dict.adminViewPreviewMissingFx('EUR'), `${locale}.adminViewPreviewMissingFx`).not.toMatch(
        /^\s*☞/,
      );
    }
  });
});
