import type { AdminItemGroupDto } from '../../lib/api';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { ModalDialog } from '../ModalDialog';

interface GroupDeleteModalProps {
  group: AdminItemGroupDto;
  locale: Locale;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

// DESIGN.md §5.10 & ADR 0009: confirmation slip stating member items will be ungrouped, not deleted.
export function GroupDeleteModal({
  group,
  locale,
  pending,
  error,
  onClose,
  onConfirm,
}: GroupDeleteModalProps) {
  const dict = getDictionary(locale);

  return (
    <ModalDialog
      titleId="group-delete-title"
      title={dict.adminGroupDeleteHead}
      maxWidthClass="max-w-[460px]"
      ruleMarginClass="mb-4"
      closeLabel={dict.close}
      dismissDisabled={pending}
      onClose={onClose}
    >
      <p className="text-[15px] leading-relaxed">{dict.adminGroupDeleteBody(group.name)}</p>

      {error ? (
        <p className="t-verm text-[14px] mt-3" role="alert">
          ☞ {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 mt-6">
        <button type="button" className="btn btn-danger" disabled={pending} onClick={onConfirm}>
          {dict.adminGroupDeleteConfirm}
        </button>
        <button type="button" className="btn btn-secondary" disabled={pending} onClick={onClose}>
          {dict.adminCancel}
        </button>
      </div>
    </ModalDialog>
  );
}
