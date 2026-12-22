"use client";
import { useEffect, useEffectEvent, useRef } from "react";
import { takeShared } from "@/lib/shared-file";

/** What browsers tell an installed app each time it is opened. */
type Launch = {
  targetURL?: string;
  files?: readonly { getFile(): Promise<File> }[];
};
type LaunchQueue = { setConsumer(consumer: (launch: Launch) => void): void };
/** Without a file, somebody wants to start something new. */
type Opened = File | "new" | "record";

/**
 * Files that the device opens with the installed studio, or that another app
 * has shared with it. They wait until there is nothing else going on.
 */
export function useOpenedFiles(
  free: boolean,
  on: {
    open: (what: Opened) => void;
    /** What was shared did not get here. */
    lost: () => void;
  },
) {
  const waiting = useRef<Opened[]>([]);
  const next = useEffectEvent(() => {
    const what = free && waiting.current.shift();
    if (what) on.open(what);
  });
  const follow = useEffectEvent(async ({ targetURL, files = [] }: Launch) => {
    const { searchParams } = new URL(targetURL ?? "", location.href);
    for (const start of ["new", "record"] as const)
      if (searchParams.has(start)) waiting.current.push(start);
    if (searchParams.has("shared")) {
      const file = await takeShared().catch(() => undefined);
      if (file) waiting.current.push(file);
      else on.lost();
    }
    for (const handle of files) waiting.current.push(await handle.getFile());
    next();
  });
  useEffect(() => {
    const here = new URL(location.href);
    void follow({ targetURL: here.href });
    // Nothing of this happens again when the page is loaded another time.
    for (const name of ["new", "record", "shared"])
      here.searchParams.delete(name);
    if (here.href !== location.href) history.replaceState(null, "", here);
    const { launchQueue } = window as { launchQueue?: LaunchQueue };
    launchQueue?.setConsumer((launch) => void follow(launch));
  }, []);
  useEffect(() => {
    if (free) next();
  }, [free]);
}
