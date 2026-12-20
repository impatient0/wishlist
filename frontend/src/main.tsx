import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts';
import './styles/app.css';
import { App } from './App';
import { applyDocumentPrefs, getInitialLocale, getInitialMode } from './lib/prefs';
import { extractRecoveryCodeFromHash } from './lib/routing';

// Sync lang and data-mode before React renders so initial paint matches stored/system preferences (DESIGN.md §2, §8).
applyDocumentPrefs(getInitialLocale(), getInitialMode());

// ADR 0007: read and strip #recover=<code> from location.hash immediately so it never stays in history or copy-paste.
const initialRecoveryCode = extractRecoveryCodeFromHash(window.location.hash);
if (initialRecoveryCode !== null) {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root element');
}

createRoot(rootEl).render(
  <StrictMode>
    <App initialRecoveryCode={initialRecoveryCode} />
  </StrictMode>,
);
