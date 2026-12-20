import { useMemo, useState, type FormEvent } from 'react';
import { ColophonFooter } from '../ColophonFooter';
import { LangToggle, ModeToggle } from '../LangModeToggles';
import { ApiError } from '../../lib/api';
import { formatLongDate } from '../../lib/format';
import { getDictionary } from '../../lib/i18n';
import type { ColorMode, Locale } from '../../lib/prefs';

interface AdminLoginViewProps {
  locale: Locale;
  mode: ColorMode;
  sessionNotice: string | null;
  onToggleLocale: () => void;
  onToggleMode: () => void;
  onLogin: (password: string) => Promise<void>;
}

// DESIGN.md §1, §5.9 & ADR 0004: Broadsheet & Planner owner login view.
export function AdminLoginView({
  locale,
  mode,
  sessionNotice,
  onToggleLocale,
  onToggleMode,
  onLogin,
}: AdminLoginViewProps) {
  const dict = getDictionary(locale);
  const today = useMemo(() => new Date(), []);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const displayError = error ?? sessionNotice;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password.length === 0) {
      setError(dict.adminAuthRequired);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onLogin(password);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError(dict.adminAuthRateLimited);
      } else if (err instanceof ApiError && err.status === 401) {
        setError(dict.adminAuthInvalid);
      } else {
        setError(`☞ ${dict.actionFailed}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page-shell">
      <div className="admin-folio t-label t-ink2">
        <span>{formatLongDate(today, locale)}</span>
        <span>{dict.adminLedger}</span>
        <span className="inline-flex items-center gap-3">
          <LangToggle locale={locale} onToggle={onToggleLocale} />
          <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
        </span>
      </div>
      <div className="oxford" />
      <h1 className="t-display-900 masthead-title">{dict.adminTitle}</h1>
      <div className="oxford" />

      <section className="admin-login-box" aria-labelledby="admin-login-title">
        <h2 id="admin-login-title" className="t-display text-[24px] mb-2">
          {dict.adminLoginHead}
        </h2>
        <div className="oxford mb-4" />
        <p className="text-[15px] t-ink2 mb-5">{dict.adminLoginSub}</p>

        <form onSubmit={handleSubmit} noValidate>
          <label htmlFor="admin-password" className="t-label block mb-1.5">
            {dict.adminPasswordLabel}
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            className={`field ${displayError ? 'field-error' : ''}`}
            placeholder={dict.adminPasswordPlaceholder}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (error) {
                setError(null);
              }
            }}
          />

          {displayError ? (
            <p className="t-verm text-[14px] mt-2" role="alert">
              {displayError}
            </p>
          ) : null}

          <button type="submit" className="btn btn-primary w-full mt-5" disabled={submitting}>
            {submitting ? dict.adminSigningIn : dict.adminSignIn}
          </button>
        </form>
      </section>

      <ColophonFooter locale={locale} showApprox={false} leftText={dict.adminLedger} />
    </main>
  );
}
