"use client";
import { useEffect, useEffectEvent } from "react";

/** Lets the browser ask whether somebody really wants to leave. */
export function useLastWarning(
  /** Whether they would lose something right then. */
  isAtRisk: () => boolean,
) {
  const ask = useEffectEvent((event: BeforeUnloadEvent) => {
    if (isAtRisk()) event.preventDefault();
  });
  useEffect(() => {
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);
}
