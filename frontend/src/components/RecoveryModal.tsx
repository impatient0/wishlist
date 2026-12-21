import { useState, type FormEvent } from 'react';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';
import { ModalDialog } from './ModalDialog';

export type RecoveryModalTab = 'enter' | 'mine';

interface RecoveryModalProps {
  locale: Locale;
  initialTab: RecoveryModalTab;
  hasVisitorSession: boolean;
  sessionCode: string | null;
  onClose: () => void;
  onRedeem: (code: string) => Promise<string | null>;
  onRotate: () => Promise<string | null>;
  onCopyCode: (code: string) => void;
  onCopyLink: (code: string) => void;
}

// DESIGN.md §5.7, §5.9 & §5.10: recovery modal for code redemption and on-demand rotation (ADR 0004).
export function RecoveryModal({
  locale,
  initialTab,
  hasVisitorSession,
  sessionCode,
  onClose,
  onRedeem,
  onRotate,
  onCopyCode,
  onCopyLink,
}: RecoveryModalProps) {
  const dict = getDictionary(locale);
  const [tab, setTab] = useState<RecoveryModalTab>(initialTab);
  const [inputCode, setInputCode] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRedeemSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = inputCode.trim();
    if (trimmed.length === 0) {
      setFormError(dict.recRequired);
      return;
    }
    setSubmitting(true);
    setFormError(null);
    const errorMessage = await onRedeem(trimmed);
    setSubmitting(false);
    if (errorMessage !== null) {
      setFormError(errorMessage);
    }
  };

  const handleRotateClick = async () => {
    setSubmitting(true);
    setRotateError(null);
    const errorMessage = await onRotate();
    setSubmitting(false);
    if (errorMessage !== null) {
      setRotateError(errorMessage);
    }
  };

  return (
    <ModalDialog
      titleId="recovery-modal-title"
      title={dict.recHead}
      maxWidthClass="max-w-[460px]"
      ruleMarginClass="mb-4"
      closeLabel={dict.close}
      dismissDisabled={submitting}
      onClose={onClose}
    >
      <div className="tabs tabs-sm mb-5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'enter'}
            className={`tab ${tab === 'enter' ? 'tab-active' : ''}`}
            onClick={() => {
              setTab('enter');
              setFormError(null);
            }}
          >
            {dict.recEnter}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'mine'}
            className={`tab ${tab === 'mine' ? 'tab-active' : ''}`}
            onClick={() => {
              setTab('mine');
              setRotateError(null);
            }}
          >
            {dict.recMine}
          </button>
      </div>

        {tab === 'enter' ? (
          <form onSubmit={handleRedeemSubmit} noValidate>
            <label htmlFor="recovery-code-input" className="t-label block mb-1.5">
              {dict.stickerHead}
            </label>
            <input
              id="recovery-code-input"
              type="text"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className={`field t-mono text-[18px] tracking-[0.08em] uppercase ${
                formError ? 'field-error' : ''
              }`}
              placeholder={dict.recPlaceholder}
              value={inputCode}
              onChange={(event) => {
                setInputCode(event.target.value);
                if (formError) {
                  setFormError(null);
                }
              }}
            />
            {formError ? (
              <p className="t-verm text-[14px] mt-2" role="alert">
                ☞ {formError}
              </p>
            ) : null}
            <button type="submit" className="btn btn-primary w-full mt-4" disabled={submitting}>
              {dict.recRedeem}
            </button>
          </form>
        ) : hasVisitorSession ? (
          <div>
            {sessionCode ? (
              <>
                <div className="sticker px-4 py-3 t-mono font-bold text-[20px] tracking-[0.08em] text-center select-all break-all">
                  {sessionCode}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onCopyCode(sessionCode)}
                  >
                    {dict.copyCode}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onCopyLink(sessionCode)}
                  >
                    {dict.copyLink}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[15px] t-ink2">{dict.recHiddenHint}</p>
            )}
            {rotateError ? (
              <p className="t-verm text-[14px] mt-3" role="alert">
                ☞ {rotateError}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary w-full mt-3"
              disabled={submitting}
              onClick={handleRotateClick}
            >
              ↻ {dict.recRotate}
            </button>
          </div>
        ) : (
          <p className="italic t-ink2 py-2">{dict.recNone}</p>
        )}
    </ModalDialog>
  );
}
