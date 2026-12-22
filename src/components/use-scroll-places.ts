"use client";
import { useLayoutEffect, useRef } from "react";

/** Windows that show one section of the editor at a time, as in editor.css. */
const ONE_SECTION = "(max-width: 760px)";

/**
 * Pages, and the sections of the editor on phones, share one scroll position.
 * This gives each of them a place of its own; a new one starts at the top.
 */
export function useScrollPlaces(page: string, section: string) {
  const places = useRef(new Map<string, number>());
  const shown = useRef({ page, section });
  useLayoutEffect(() => {
    const kept = places.current;
    const key = `${page} ${section}`;
    const before = shown.current;
    shown.current = { page, section };
    if (
      before.page !== page ||
      (before.section !== section && matchMedia(ONE_SECTION).matches)
    )
      window.scrollTo(0, kept.get(key) ?? 0);
    const keep = () => void kept.set(key, window.scrollY);
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, [page, section]);
}
