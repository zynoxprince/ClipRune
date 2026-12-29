"use client";
import { useCallback, useSyncExternalStore } from "react";

/** Phones show one part of the studio at a time, like in the styles. */
export const PHONE = "(max-width: 760px)";

/** Whether the window is like this now, for what styles cannot do alone. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  );
}
