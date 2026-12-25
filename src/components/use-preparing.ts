"use client";
import { useEffect, useRef, useState } from "react";
import { tellOutside } from "@/lib/done-notice";
import type { Converting } from "@/lib/source-file";
import { describeProgress, withTimeLeft, type Progress } from "@/lib/time-left";
import { useLastWarning } from "./use-last-warning";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";

/** Something that has to happen with files before anybody can use them. */
export type Preparation = Progress & {
  /** Such as “Converting “Holiday.avi””. */
  what: string;
};
/** Such as “Converting “Holiday.avi”… 42% · about 3 min left”. */
export const describePreparation = ({ what, ...progress }: Preparation) =>
  `${what}… ${describeProgress(progress)}`;
export type PreparingTools = {
  signal: AbortSignal;
  /** Tells how much of something is done, from 0 to 1. */
  follow: (what: string) => (share: number) => void;
  /** For whoever opens a file that this browser may not be able to read. */
  converting: (file: Pick<File, "name">) => Converting;
};

/** Nobody has to hear about what is over in a moment. */
const SOON_MS = 400;

/** Opens files, which takes a while if they have to be converted first. */
export function usePreparing(
  /** Called as soon as somebody should see that it takes a while. */
  onWait?: () => void,
) {
  /** Only there while it takes long enough to be worth a word. */
  const [preparation, setPreparation] = useState<Preparation>();
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);
  useWakeLock(!!preparation);
  useWorkTitle(
    preparation &&
      `${Math.round(preparation.share * 100)}% ${preparation.what}`,
  );
  useLastWarning(() => !!preparation);

  /** Resolves to nothing if somebody has called it off. */
  async function run<T>(
    work: (tools: PreparingTools) => Promise<T>,
  ): Promise<T | undefined> {
    const controller = new AbortController();
    const { signal } = controller;
    running.current?.abort();
    running.current = controller;
    let latest: Preparation | undefined;
    let isLong = false;
    let isShown = false;
    function show() {
      if (!isLong || !latest || signal.aborted) return;
      setPreparation(latest);
      if (!isShown) onWait?.();
      isShown = true;
    }
    const timer = setTimeout(() => {
      isLong = true;
      show();
    }, SOON_MS);
    const follow = (what: string) =>
      withTimeLeft((progress) => {
        latest = { what, ...progress };
        show();
      });
    // Whoever calls it off does not wait until everything has noticed that.
    const calledOff = new Promise<undefined>((resolve) =>
      signal.addEventListener("abort", () => resolve(undefined)),
    );
    try {
      const done = await Promise.race([
        work({
          signal,
          follow,
          converting: ({ name }) => ({
            signal,
            onProgress: follow(`Converting “${name}”`),
          }),
        }),
        calledOff,
      ]);
      if (signal.aborted) return;
      if (isShown)
        tellOutside("Your file is ready", "Go on with it in ClipRune.");
      return done;
    } catch (error) {
      if (signal.aborted) return;
      if (isShown)
        tellOutside("Your file needs attention", (error as Error).message);
      throw error;
    } finally {
      clearTimeout(timer);
      if (running.current === controller) {
        running.current = null;
        setPreparation(undefined);
      }
    }
  }
  return {
    preparation,
    run,
    isRunning: () => !!running.current,
    cancel: () => running.current?.abort(),
  };
}
/** What there is to see and to do meanwhile. */
export type Preparing = Pick<
  ReturnType<typeof usePreparing>,
  "preparation" | "cancel"
>;
