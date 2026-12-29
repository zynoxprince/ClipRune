"use client";
import { Redo2, Undo2 } from "lucide-react";
import { useShortcutHint } from "./shortcut-keys";

/** Goes through the changes, back and forth. */
export function UndoRedo({
  className,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  className: string;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const hint = useShortcutHint();
  return (
    <div className={className}>
      <button
        className="icon-button"
        disabled={!canUndo}
        onClick={onUndo}
        aria-label="Undo"
        title={hint("Undo", "undo")}
      >
        <Undo2 size={17} />
      </button>
      <button
        className="icon-button"
        disabled={!canRedo}
        onClick={onRedo}
        aria-label="Redo"
        title={hint("Redo", "redo")}
      >
        <Redo2 size={17} />
      </button>
    </div>
  );
}
