"use client";
import { useEffect, useRef, useState } from "react";
import { keepStudio } from "@/lib/offline-copy";
import {
  getEverything,
  lookAtTools,
  removeEverything,
  type OfflineState,
} from "@/lib/offline-tools";
import type { SpeechModelId } from "@/lib/speech-models";

const LOOK_AGAIN = 1_000;
/** Whole megabytes are enough to see that it goes on. */
const STEP = 1024 ** 2;

/** What works without a connection, and a way to get the rest of it here. */
export function useOfflineTools(speech: SpeechModelId) {
  const [tools, setTools] = useState<OfflineState>();
  const [done, setDone] = useState<number>();
  const [error, setError] = useState("");
  const running = useRef<AbortController>(undefined);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let shown = true;
    const look = async () => {
      let problem = "";
      let found = await lookAtTools(speech).catch(() => undefined);
      if (!found) {
        // This happens by itself when the studio opens, but it can fail then.
        problem = await keepStudio().then(() => "", messageOf);
        found = await lookAtTools(speech).catch(() => undefined);
      }
      if (!shown) return;
      setTools(found);
      setError(problem);
      if (!found) timer = setTimeout(look, LOOK_AGAIN);
    };
    void look();
    return () => {
      shown = false;
      clearTimeout(timer);
      running.current?.abort();
    };
  }, [speech]);

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    const abort = new AbortController();
    running.current = abort;
    setError("");
    try {
      await work(abort.signal);
    } catch (cause) {
      if (!abort.signal.aborted) setError(messageOf(cause));
    } finally {
      running.current = undefined;
      const now = await lookAtTools(speech).catch(() => undefined);
      setTools((before) => now ?? before);
      setDone(undefined);
    }
  }
  return {
    tools,
    /** Bytes that have come so far, while they do. */
    done,
    error,
    getReady: () =>
      run((signal) => {
        setDone(0);
        return getEverything(speech, {
          signal,
          onProgress: (bytes) => setDone(Math.floor(bytes / STEP) * STEP),
        });
      }),
    remove: () => run(removeEverything),
    cancel: () => running.current?.abort(),
  };
}

function messageOf(cause: unknown) {
  if (cause instanceof DOMException && cause.name === "QuotaExceededError")
    return "There is no room for this on your device. Remove a video copy you no longer need, then try again.";
  if (cause instanceof TypeError || !(cause instanceof Error) || !cause.message)
    return "Not everything could be kept here. Check your connection and try again.";
  return cause.message;
}
