import { describe, expect, it } from 'vitest';
import {
  LOCALE_STORAGE_KEY,
  MODE_STORAGE_KEY,
  detectDefaultLocale,
  detectDefaultMode,
  readStoredLocale,
  readStoredMode,
  writeStoredLocale,
  writeStoredMode,
  type KeyValueStorage,
} from './prefs';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('locale and theme preferences', () => {
  it('defaults locale from navigator.language (ru* -> ru, else en)', () => {
    expect(detectDefaultLocale('ru')).toBe('ru');
    expect(detectDefaultLocale('ru-RU')).toBe('ru');
    expect(detectDefaultLocale('RU-KZ')).toBe('ru');
    expect(detectDefaultLocale('en-US')).toBe('en');
    expect(detectDefaultLocale('de-DE')).toBe('en');
    expect(detectDefaultLocale(undefined)).toBe('en');
  });

  it('defaults colour mode from prefers-color-scheme', () => {
    expect(detectDefaultMode(true)).toBe('dark');
    expect(detectDefaultMode(false)).toBe('light');
  });

  it('persists valid values and ignores invalid entries or throwing storage', () => {
    const storage = createMemoryStorage();
    expect(readStoredLocale(storage)).toBeNull();
    expect(readStoredMode(storage)).toBeNull();

    writeStoredLocale('en', storage);
    writeStoredMode('dark', storage);
    expect(readStoredLocale(storage)).toBe('en');
    expect(readStoredMode(storage)).toBe('dark');

    storage.setItem(LOCALE_STORAGE_KEY, 'fr');
    storage.setItem(MODE_STORAGE_KEY, 'sepia');
    expect(readStoredLocale(storage)).toBeNull();
    expect(readStoredMode(storage)).toBeNull();

    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredLocale(broken)).toBeNull();
    expect(readStoredMode(broken)).toBeNull();
    expect(() => writeStoredLocale('ru', broken)).not.toThrow();
    expect(() => writeStoredMode('light', broken)).not.toThrow();
  });
});
