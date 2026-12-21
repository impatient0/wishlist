import { useEffect, type ReactNode } from 'react';

interface ModalDialogProps {
  titleId: string;
  title: string;
  kicker?: string;
  maxWidthClass: 'max-w-[460px]' | 'max-w-[520px]';
  ruleMarginClass: 'mb-4' | 'mb-5';
  closeLabel: string;
  dismissDisabled: boolean;
  onClose: () => void;
  children: ReactNode;
}

// DESIGN.md §5.10: shared --paper modal slip with Oxford rule, hard-6 shadow (via .modal), and Escape/backdrop guards.
export function ModalDialog({
  titleId,
  title,
  kicker,
  maxWidthClass,
  ruleMarginClass,
  closeLabel,
  dismissDisabled,
  onClose,
  children,
}: ModalDialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dismissDisabled) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, dismissDisabled]);

  const heading = (
    <h2 id={titleId} className="t-display text-[24px]">
      {title}
    </h2>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !dismissDisabled) {
          onClose();
        }
      }}
    >
      <div
        className={`modal w-full ${maxWidthClass} p-6 max-h-[90vh] overflow-y-auto`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="flex justify-between items-start gap-2">
          {kicker ? (
            <div className="min-w-0">
              <p className="t-label t-verm mb-1">{kicker}</p>
              {heading}
            </div>
          ) : (
            heading
          )}
          <button
            type="button"
            className="modal-close"
            disabled={dismissDisabled}
            onClick={onClose}
            aria-label={closeLabel}
          >
            ✕
          </button>
        </div>
        <div className={`oxford mt-3 ${ruleMarginClass}`} />
        {children}
      </div>
    </div>
  );
}
