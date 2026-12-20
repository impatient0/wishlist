interface ToastProps {
  message: string | null;
}

// DESIGN.md §5.10: teleprinter toast strip (--ink / --paper, JetBrains Mono 13px, bottom-centre, aria-live="polite").
export function Toast({ message }: ToastProps) {
  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 bottom-5 z-[60] max-w-[calc(100vw-32px)]"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {message ? <div className="toast px-4 py-2.5 text-center">{message}</div> : null}
    </div>
  );
}
