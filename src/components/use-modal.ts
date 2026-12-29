"use client";
import { useEffect, type RefObject } from "react";

/**
 * Shows a dialog on top of everything as long as it is there. Afterwards,
 * whoever uses a keyboard goes on where they have been.
 */
export function useModal(dialog: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const element = dialog.current;
    const from = document.activeElement;
    // Whoever has clicked a button is done with it. If it had the focus again,
    // the space bar would press it, instead of playing the clip.
    const returns =
      from instanceof HTMLElement && from.matches(":focus-visible");
    element?.showModal();
    return () => {
      element?.close();
      // Something else may have the focus by now, such as what was asked for.
      if (returns && document.activeElement === document.body)
        from.focus({ preventScroll: true });
    };
  }, [dialog]);
}
