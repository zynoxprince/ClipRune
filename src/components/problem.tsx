"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** Brings something into view once it is there, and when it changes. */
export function useInView<T extends Element>(what: unknown) {
  const place = useRef<T>(null);
  useEffect(() => {
    // Some browsers hand out a promise here.
    void place.current?.scrollIntoView({ block: "nearest" });
  }, [what]);
  return place;
}

/** Why something did not work, in view of whoever has just tried it. */
export function Problem({ children }: { children: ReactNode }) {
  const place = useInView<HTMLParagraphElement>(children);
  return (
    <p ref={place} className="error-text" role="alert">
      {children}
    </p>
  );
}
