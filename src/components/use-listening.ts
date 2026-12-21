"use client";
import { useEffect, useRef, useState } from "react";
import { listen } from "@/lib/listen";
import type { Waveform } from "@/lib/waveform";

export type Listening = ReturnType<typeof useListening>;
type Job = {
  controller: AbortController;
  work: Promise<Waveform | undefined>;
};

/**
 * Listens to the attached video when somebody first needs its waveform or its
 * silences. Everybody who asks meanwhile waits for the same pass.
 */
export function useListening({
  media,
  projectId,
  duration,
  onHeard,
}: {
  media?: Blob;
  projectId?: string;
  duration: number;
  onHeard: (waveform: Waveform, source: Blob) => void;
}) {
  /** From 0 to 1 while listening. */
  const [share, setShare] = useState<number>();
  const [error, setError] = useState("");
  const job = useRef<Job | null>(null);
  const [seen, setSeen] = useState(media);
  if (seen !== media) {
    setSeen(media);
    setError("");
  }
  useEffect(() => () => job.current?.controller.abort(), [media, projectId]);

  /** Resolves to what was heard, or to undefined when it did not work out. */
  function start(): Promise<Waveform | undefined> {
    if (job.current) return job.current.work;
    if (!media || !duration) return Promise.resolve(undefined);
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      setError("");
      setShare(0);
      try {
        const waveform = await listen(media, {
          duration,
          signal,
          onProgress: setShare,
        });
        signal.throwIfAborted();
        onHeard(waveform, media);
        return waveform;
      } catch (error) {
        if (!signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "The sound of this video could not be read.",
          );
      } finally {
        if (job.current?.controller === controller) {
          job.current = null;
          setShare(undefined);
        }
      }
    };
    const work = run();
    job.current = { controller, work };
    return work;
  }

  return { busy: share !== undefined, share: share ?? 0, error, start };
}
