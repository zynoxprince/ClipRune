"use client";
import { useEffect } from "react";
import { keepStudio } from "@/lib/offline-copy";

/** Keeps the studio on the device once it has opened and nothing else loads. */
export function KeepStudio() {
  useEffect(() => {
    // It works just as well without this, as long as there is a connection.
    const keep = () => void keepStudio().catch(() => {});
    if (document.readyState === "complete") {
      const timer = setTimeout(keep, 1_000);
      return () => clearTimeout(timer);
    }
    window.addEventListener("load", keep, { once: true });
    return () => window.removeEventListener("load", keep);
  }, []);
  return null;
}
