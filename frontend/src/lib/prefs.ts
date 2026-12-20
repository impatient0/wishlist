// DESIGN.md §2 & §9: locale and colour mode detection, persistence, and <html> attribute sync.
export type Locale = 'ru' | 'en';
export type ColorMode = 'light' | 'dark';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LOCALE_STORAGE_KEY = 'wishlist:locale';
export const MODE_STORAGE_KEY = 'wishlist:mode';

export function detectDefaultLocale(navigatorLanguage: string | undefined): Locale {
  if (navigatorLanguage && navigatorLanguage.toLowerCase().startsWith('ru')) {
    return 'ru';
  }
  return 'en';
}

export function detectDefaultMode(prefersDark: boolean): ColorMode {
  return prefersDark ? 'dark' : 'light';
}

function getSafeLocalStorage(): KeyValueStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readStoredLocale(storage: KeyValueStorage | null = getSafeLocalStorage()): Locale | null {
  if (!storage) {
    return null;
  }
  try {
    const value = storage.getItem(LOCALE_STORAGE_KEY);
    return value === 'ru' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredLocale(
  locale: Locale,
  storage: KeyValueStorage | null = getSafeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function readStoredMode(storage: KeyValueStorage | null = getSafeLocalStorage()): ColorMode | null {
  if (!storage) {
    return null;
  }
  try {
    const value = storage.getItem(MODE_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredMode(
  mode: ColorMode,
  storage: KeyValueStorage | null = getSafeLocalStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function getInitialLocale(): Locale {
  const stored = readStoredLocale();
  if (stored !== null) {
    return stored;
  }
  const navLang = typeof navigator !== 'undefined' ? navigator.language : undefined;
  return detectDefaultLocale(navLang);
}

export function getInitialMode(): ColorMode {
  const stored = readStoredMode();
  if (stored !== null) {
    return stored;
  }
  const prefersDark =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;
  return detectDefaultMode(prefersDark);
}

export function applyDocumentPrefs(locale: Locale, mode: ColorMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.lang = locale;
  document.documentElement.dataset.mode = mode;
}
