"use client";
import { useEffect, useState } from "react";
import { tellOutside } from "@/lib/done-notice";
import { WAITING_FOR_TAB } from "@/lib/export-stages";
import { showInTitle } from "@/lib/tab-title";

/** Shows in the tab's title what goes on, as long as there is something. */
export function useWorkTitle(text: string | undefined) {
  const [work] = useState(() => ({}));
  useEffect(() => showInTitle(work, text), [work, text]);
  useEffect(() => () => showInTitle(work, undefined), [work]);
}

const WAITING = "Waiting for this tab";
/** The same for an export, which may have to wait for its tab. */
export function useExportTitle(share: number | undefined, stage: string) {
  const waiting = share !== undefined && stage === WAITING_FOR_TAB;
  useWorkTitle(
    share === undefined
      ? undefined
      : waiting
        ? WAITING
        : `${Math.round(share * 100)}% Exporting`,
  );
  useEffect(() => {
    if (waiting)
      tellOutside(
        WAITING,
        "A recording can only go on while its tab is visible.",
      );
  }, [waiting]);
}
