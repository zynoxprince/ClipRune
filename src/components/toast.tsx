"use client";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

export type Notice = {
  message: string;
  /** Offers to take back what was just done. */
  undo?: string;
  /** Offers what goes well with it, or what somebody may have meant instead. */
  offer?: { label: string; accept: () => void; instead?: true };
};

/** Long enough to read, and to decide where there is something to decide. */
const SHOWN_MS = 6_500;
const OFFERED_MS = 12_000;

/** Says what happened, for a while. It waits for whoever is about to use it. */
export function Toast({
  notice,
  covered,
  onUndo,
  onDismiss,
}: {
  notice: Notice;
  /** A dialog lies on top, so nobody can read this now. */
  covered: boolean;
  onUndo: () => void;
  /**
   * Takes this one away, and never another that is there by now: a timer can
   * be over in the moment before it is stopped. This has to stay the same
   * function, or the time starts again.
   */
  onDismiss: (notice: Notice) => void;
}) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || covered) return;
    const hasChoice = !!notice.undo || !!notice.offer;
    const timer = setTimeout(
      () => onDismiss(notice),
      hasChoice ? OFFERED_MS : SHOWN_MS,
    );
    return () => clearTimeout(timer);
  }, [notice, held, covered, onDismiss]);
  return (
    <div
      className="toast"
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="toast-text">
        <span>{notice.message}</span>
        {(notice.offer || notice.undo) && (
          <span className="toast-choices">
            {notice.offer && (
              <button
                className="text-link"
                onClick={() => {
                  onDismiss(notice);
                  // Once there is something newer, that would be taken back.
                  if (notice.offer?.instead && notice.undo) onUndo();
                  notice.offer?.accept();
                }}
              >
                {notice.offer.label}
              </button>
            )}
            {notice.undo && (
              <button className="text-link" onClick={onUndo}>
                {notice.undo}
              </button>
            )}
          </span>
        )}
      </div>
      <button
        aria-label="Dismiss notification"
        className="icon-button"
        onClick={() => onDismiss(notice)}
      >
        <X size={16} />
      </button>
    </div>
  );
}
