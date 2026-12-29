"use client";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./more-options.module.css";

/** What a dialog can do besides, with what is chosen there in one line. */
export function MoreOptions({
  title,
  state,
  opens = false,
  children,
}: {
  title: string;
  /** What is chosen as long as nobody looks inside. */
  state?: string;
  /** Something in it needs attention. */
  opens?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(opens);
  const [needsLook, setNeedsLook] = useState(opens);
  if (needsLook !== opens) {
    setNeedsLook(opens);
    if (opens) setOpen(true);
  }
  return (
    <details
      className={styles.more}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span>{title}</span>
        {state && <small>{state}</small>}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}
