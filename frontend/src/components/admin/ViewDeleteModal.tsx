import type { ViewConfigDto } from '../../lib/api';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { ModalDialog } from '../ModalDialog';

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

  return (
    <ModalDialog
      titleId="view-delete-title"
      title={dict.adminViewDeleteHead}
      maxWidthClass="max-w-[460px]"
      ruleMarginClass="mb-4"
      closeLabel={dict.close}
      dismissDisabled={pending}
      onClose={onClose}
    >
      <p className="text-[15px] leading-relaxed">{dict.adminViewDeleteBody(view.name)}</p>

      {error ? (
        <p className="t-verm text-[14px] mt-3" role="alert">
          ☞ {error}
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
    </ModalDialog>
  );
}
