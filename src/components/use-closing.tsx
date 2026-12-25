"use client";
import { useState } from "react";
import { Problem } from "./problem";

/** Asks once. A stray click beside a dialog must not cost minutes of work. */
export function useClosing(
  /** What somebody would lose right now, in words. */
  risk: string | false | undefined,
  leave: () => void,
) {
  const [warned, setWarned] = useState<string>();
  // Something else would be lost by now, or nothing at all.
  if (warned && warned !== risk) setWarned(undefined);
  const isWarned = !!risk && warned === risk;
  return {
    /** For whatever closes the dialog. */
    close: () => (risk && !isWarned ? setWarned(risk) : leave()),
    /** Says so, once somebody was about to do it. */
    warning: isWarned && (
      <Problem>
        {risk}{" "}
        <button type="button" className="text-link" onClick={leave}>
          Close anyway
        </button>
      </Problem>
    ),
  };
}
