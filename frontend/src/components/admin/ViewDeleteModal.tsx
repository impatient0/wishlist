import { useEffect } from 'react';
import type { ViewConfigDto } from '../../lib/api';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';

interface ViewDeleteModalProps {
  view: ViewConfigDto;
  locale: Locale;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

// DESIGN.md §5.10: confirmation slip before permanently invalidating a shared view slug.
export function ViewDeleteModal({
  view,
  locale,
  pending,
  error,
  onClose,
  onConfirm,
}: ViewDeleteModalProps) {
  const dict = getDictionary(locale);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, pending]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) {
          onClose();
        }
      }}
    >
      <div
        className="modal w-full max-w-[460px] p-6 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="view-delete-title"
      >
        <div className="flex justify-between items-start gap-2">
          <h2 id="view-delete-title" className="t-display text-[24px]">
            {dict.adminViewDeleteHead}
          </h2>
          <button
            type="button"
            className="modal-close"
            disabled={pending}
            onClick={onClose}
            aria-label={dict.close}
          >
            ✕
          </button>
        </div>
        <div className="oxford mt-3 mb-4" />

        <p className="text-[15px] leading-relaxed">{dict.adminViewDeleteBody(view.name)}</p>

        {error ? (
          <p className="t-verm text-[14px] mt-3" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 mt-6">
          <button type="button" className="btn btn-danger" disabled={pending} onClick={onConfirm}>
            {dict.adminViewDeleteConfirm}
          </button>
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={onClose}>
            {dict.adminCancel}
          </button>
        </div>
      </div>
    </div>
  );
}
