"use client";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./clip-items.module.css";

/** What can be changed about an item of a list, below its name. */
export function ItemControls({
  inView = true,
  children,
}: {
  /** Brings the item into view, wherever it was opened from. */
  inView?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const item = inView && root.current?.parentElement;
    if (!item) return;
    void item.scrollIntoView({ block: "nearest" });
    // Of an item that is taller than its list, the beginning matters.
    void item.firstElementChild?.scrollIntoView({ block: "nearest" });
  }, [inView]);
  return (
    <div ref={root} className={styles.controls}>
      {children}
    </div>
  );
}
