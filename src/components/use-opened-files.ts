"use client";
import { useEffect, useEffectEvent, useRef } from "react";
import { takeShared } from "@/lib/shared-file";

/** What browsers tell an installed app each time it is opened. */
type Launch = {
  targetURL?: string;
  files?: readonly { getFile(): Promise<File> }[];
};
type LaunchQueue = { setConsumer(consumer: (launch: Launch) => void): void };

/**
 * Files that the device opens with the installed studio, or that another app
 * has shared with it. They wait until there is nothing else going on.
 */
export function useOpenedFiles(
  free: boolean,
  on: {
    /** Without a file, somebody only wants to start something new. */
    open: (file?: File) => void;
    /** What was shared did not get here. */
    lost: () => void;
  },
) {
  const waiting = useRef<(File | undefined)[]>([]);
  const next = useEffectEvent(() => {
    if (free && waiting.current.length) on.open(waiting.current.shift());
  });
  const follow = useEffectEvent(async ({ targetURL, files = [] }: Launch) => {
    const { searchParams } = new URL(targetURL ?? "", location.href);
    if (searchParams.has("new")) waiting.current.push(undefined);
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
    here.searchParams.delete("new");
    here.searchParams.delete("shared");
    if (here.href !== location.href) history.replaceState(null, "", here);
    const { launchQueue } = window as { launchQueue?: LaunchQueue };
    launchQueue?.setConsumer((launch) => void follow(launch));
  }, []);
  useEffect(() => {
    if (free) next();
  }, [free]);
}
