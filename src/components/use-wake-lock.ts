"use client";
import { useEffect } from "react";

/** Keeps the screen on while something long runs, where browsers allow it. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let over = false;
    let lock: WakeLockSentinel | undefined;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await navigator.wakeLock
        .request("screen")
        // Low battery and similar refuse it. The work goes on regardless.
        .catch(() => undefined);
      if (over) void next?.release();
      else lock = next;
    };
    void request();
    // Browsers take it back whenever the tab is hidden.
    document.addEventListener("visibilitychange", request);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [active]);
}
