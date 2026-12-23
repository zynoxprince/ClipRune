"use client";
import { useEffect, useRef, useId, type ReactNode } from "react";
import { X } from "lucide-react";
export function Dialog({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  /** What somebody was using when they pressed Escape. */
  const focused = useRef<Element>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`dialog ${wide ? "dialog-wide" : ""}`}
      onCancel={(event) => {
        // Files that somebody does not choose after all are canceled, too.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        focused.current = document.activeElement;
        onClose();
      }}
      onClose={() => {
        // Browsers let nobody be held for long: if Escape is pressed again and
        // again, it closes in any case. What goes on in it would be out of
        // reach then, so it comes back unless it was allowed to go.
        const dialog = ref.current;
        if (!dialog || dialog.open) return;
        dialog.showModal();
        if (focused.current instanceof HTMLElement) focused.current.focus();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <div className="dialog-heading">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
