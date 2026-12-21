import type { AdminItemDto } from '../../lib/api';
import { getDictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { ModalDialog } from '../ModalDialog';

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

  return (
    <ModalDialog
      titleId="delete-guard-title"
      title={dict.adminGuardHead}
      kicker={dict.adminGuardKicker}
      maxWidthClass="max-w-[520px]"
      ruleMarginClass="mb-4"
      closeLabel={dict.close}
      dismissDisabled={pending}
      onClose={onClose}
    >
      <p className="text-[15px] leading-relaxed">{dict.adminGuardBody(item.name)}</p>

      {error ? (
        <p className="t-verm text-[14px] mt-3" role="alert">
          ☞ {error}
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
    </ModalDialog>
  );
}
