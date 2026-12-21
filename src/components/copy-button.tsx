"use client";
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies a text and says so right on the button. */
export function CopyButton({
  text,
  label,
  className = "button secondary",
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [outcome, setOutcome] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(undefined), 2500);
    return () => clearTimeout(timer);
  }, [outcome]);
  return (
    <button
      type="button"
      className={className}
      disabled={!text}
      onClick={() =>
        // Without permission, or on a page that is not secure, this fails.
        Promise.resolve()
          .then(() => navigator.clipboard.writeText(text))
          .then(
            () => setOutcome("copied"),
            () => setOutcome("failed"),
          )
      }
    >
      {outcome === "copied" ? <Check size={15} /> : <Copy size={15} />}{" "}
      <span aria-live="polite">
        {outcome === "copied"
          ? "Copied"
          : outcome === "failed"
            ? "Select it to copy"
            : label}
      </span>
    </button>
  );
}
