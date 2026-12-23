"use client";
import type { ReactNode } from "react";
import { TRANSITIONS, type Between } from "@/lib/transitions";
import type { Transition } from "@/lib/types";
import { Choice } from "./controls";
import styles from "./between-choice.module.css";

/** What is seen and heard where one moment ends and the next begins. */
export function BetweenChoice({
  label,
  value,
  disabled,
  onChange,
  children,
}: {
  label: string;
  value: Between;
  disabled?: boolean;
  /** Only gets what is different now. */
  onChange: (changes: Partial<Between>) => void;
  /** More about what is seen. */
  children?: ReactNode;
}) {
  return (
    <>
      <Choice<Transition>
        label={label}
        value={value.transition}
        options={TRANSITIONS}
        disabled={disabled}
        onChange={(transition) => onChange({ transition })}
      />
      {children}
      <label className={`check-row ${styles.sound}`}>
        <input
          type="checkbox"
          checked={value.sound}
          disabled={disabled}
          onChange={(event) => onChange({ sound: event.target.checked })}
        />
        <span>With a whoosh</span>
      </label>
    </>
  );
}
