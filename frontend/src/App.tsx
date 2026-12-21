import { useCallback, useEffect, useRef, useState } from 'react';
import { MastheadNotice } from './components/MastheadNotice';
import { Specks } from './components/Specks';
import { Toast } from './components/Toast';
import { getDictionary } from './lib/i18n';
import {
  applyDocumentPrefs,
  getInitialLocale,
  getInitialMode,
  writeStoredLocale,
  writeStoredMode,
  type ColorMode,
  type Locale,
} from './lib/prefs';
import { parseRoute } from './lib/routing';
import { AdminPage } from './pages/AdminPage';
import { PublicViewPage } from './pages/PublicViewPage';
import { RootPage } from './pages/RootPage';

interface AppProps {
  initialRecoveryCode: string | null;
}

export function App({ initialRecoveryCode: bootRecoveryCode }: AppProps) {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const [mode, setMode] = useState<ColorMode>(getInitialMode);
  const [pendingRecoveryCode, setPendingRecoveryCode] = useState<string | null>(bootRecoveryCode);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const route = parseRoute(typeof window !== 'undefined' ? window.location.pathname : '/');

  useEffect(() => {
    applyDocumentPrefs(locale, mode);
  }, [locale, mode]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    // DESIGN.md §5.10: teleprinter toast auto-dismisses after 3s.
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'ru' ? 'en' : 'ru';
      writeStoredLocale(next);
      return next;
    });
  }, []);

  const toggleMode = useCallback(() => {
    setMode((prev) => {
      const next: ColorMode = prev === 'light' ? 'dark' : 'light';
      writeStoredMode(next);
      return next;
    });
  }, []);

  const consumeInitialRecoveryCode = useCallback(() => {
    setPendingRecoveryCode(null);
  }, []);

  const renderPage = () => {
    switch (route.kind) {
      case 'root':
        return (
          <RootPage
            locale={locale}
            mode={mode}
            onToggleLocale={toggleLocale}
            onToggleMode={toggleMode}
          />
        );
      case 'publicView':
        return (
          <PublicViewPage
            slug={route.slug}
            initialRecoveryCode={pendingRecoveryCode}
            onConsumeInitialRecoveryCode={consumeInitialRecoveryCode}
            locale={locale}
            mode={mode}
            onToggleLocale={toggleLocale}
            onToggleMode={toggleMode}
            onToast={showToast}
          />
        );
      case 'admin':
        return (
          <AdminPage
            locale={locale}
            mode={mode}
            onToggleLocale={toggleLocale}
            onToggleMode={toggleMode}
            onToast={showToast}
          />
        );
      case 'notFound': {
        const dict = getDictionary(locale);
        return (
          <MastheadNotice
            date={new Date()}
            locale={locale}
            mode={mode}
            heading={dict.notFoundHead}
            body={dict.notFoundBody}
            onToggleLocale={toggleLocale}
            onToggleMode={toggleMode}
          />
        );
      }
    }
  };

  return (
    <div className="paper-root">
      <Specks />
      {renderPage()}
      <Toast message={toastMessage} />
    </div>
  );
}
