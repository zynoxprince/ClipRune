"use client";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

export type Notice = {
  message: string;
  /** Offers to take back what was just done. */
  undo?: string;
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
  /** Has to stay the same function, or the time starts again. */
  onDismiss: () => void;
}) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || covered) return;
    const timer = setTimeout(onDismiss, notice.undo ? OFFERED_MS : SHOWN_MS);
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
      <span>{notice.message}</span>
      {notice.undo && (
        <button className="text-link" onClick={onUndo}>
          {notice.undo}
        </button>
      )}
      <button
        aria-label="Dismiss notification"
        className="icon-button"
        onClick={onDismiss}
      >
        <X size={16} />
      </button>
    </div>
  );
}
