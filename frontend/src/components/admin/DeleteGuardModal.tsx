import { useEffect } from 'react';
import type { AdminItemDto } from '../../lib/api';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';

interface DeleteGuardModalProps {
  item: AdminItemDto;
  locale: Locale;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onArchive: () => void;
  onForceDelete: () => void;
}

// DESIGN.md §5.10 & ADR 0004: spoiler-free 409 ITEM_RESERVED guard modal with Archive primary and force-delete explicit.
export function DeleteGuardModal({
  item,
  locale,
  pending,
  error,
  onClose,
  onArchive,
  onForceDelete,
}: DeleteGuardModalProps) {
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
        className="modal w-full max-w-[520px] p-6 max-h-[90vh] overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-guard-title"
      >
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0">
            <p className="t-label t-verm mb-1">{dict.adminGuardKicker}</p>
            <h2 id="delete-guard-title" className="t-display text-[24px]">
              {dict.adminGuardHead}
            </h2>
          </div>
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

        <p className="text-[15px] leading-relaxed">{dict.adminGuardBody(item.name)}</p>

        {error ? (
          <p className="t-verm text-[14px] mt-3" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 mt-6">
          <button type="button" className="btn btn-primary" disabled={pending} onClick={onArchive}>
            {dict.adminGuardArchive}
          </button>
          <button type="button" className="btn btn-danger" disabled={pending} onClick={onForceDelete}>
            {dict.adminGuardForceDelete}
          </button>
          <button type="button" className="btn btn-secondary" disabled={pending} onClick={onClose}>
            {dict.adminCancel}
          </button>
        </div>
      </div>
    </div>
  );
}
