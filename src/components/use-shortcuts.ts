"use client";
import { useEffect, useRef } from "react";
import {
  shortcutAllowed,
  shortcutFor,
  shortcutTarget,
  type ShortcutId,
} from "@/lib/shortcuts";

/** Holding one of these keys down repeats it; other commands run once. */
const REPEATS: ReadonlySet<ShortcutId> = new Set<ShortcutId>([
  "back",
  "forward",
  "back-far",
  "forward-far",
  "previous-frame",
  "next-frame",
  "undo",
  "redo",
  "zoom-in",
  "zoom-out",
]);

/**
 * Run commands from the keyboard. Return false for a command that does not
 * apply right now, so the browser can still use the key.
 */
export function useShortcuts(run: (id: ShortcutId) => boolean | void) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Input methods use these keys to compose text.
      if (event.defaultPrevented || event.isComposing) return;
      const id = shortcutFor(event);
      if (!id || document.querySelector("dialog[open]")) return;
      const target =
        event.target instanceof Element ? event.target : document.activeElement;
      if (!shortcutAllowed(id, shortcutTarget(target), event.key)) return;
      if (event.repeat && !REPEATS.has(id)) event.preventDefault();
      else if (latest.current(id) !== false) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
