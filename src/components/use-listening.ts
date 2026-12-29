"use client";
import { useEffect, useRef, useState } from "react";
import { listen, UnreadableSoundError } from "@/lib/listen";
import { NoAudioError } from "@/lib/no-audio-error";
import type { Waveform } from "@/lib/waveform";

export type Listening = ReturnType<typeof useListening>;
/** Why nobody knows how a source sounds. */
type Failure = {
  message: string;
  /** Only another kind of file helps, however often somebody tries. */
  isUnreadable: boolean;
  /** There is nothing to hear. */
  isSilent: boolean;
};
type Job = {
  controller: AbortController;
  work: Promise<Waveform | undefined>;
  canWait: boolean;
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
  /** Also says whether somebody has waited for it. */
  onHeard: (waveform: Waveform, source: Blob, isWanted: boolean) => void;
}) {
  /** From 0 to 1 while listening. */
  const [share, setShare] = useState<number>();
  const [failure, setFailure] = useState<Failure>();
  const [canWait, setCanWait] = useState(false);
  const job = useRef<Job | null>(null);
  const [seen, setSeen] = useState(media);
  if (seen !== media) {
    setSeen(media);
    setFailure(undefined);
  }
  useEffect(() => () => job.current?.controller.abort(), [media, projectId]);

  /** Resolves to what was heard, or to undefined when it did not work out. */
  function start({ canWait = false } = {}): Promise<Waveform | undefined> {
    if (job.current) {
      if (!canWait) {
        job.current.canWait = false;
        setCanWait(false);
      }
      return job.current.work;
    }
    if (!media || !duration) return Promise.resolve(undefined);
    setCanWait(canWait);
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      setFailure(undefined);
      setShare(0);
      try {
        const waveform = await listen(media, {
          duration,
          signal,
          onProgress: setShare,
        });
        signal.throwIfAborted();
        onHeard(waveform, media, !job.current?.canWait);
        return waveform;
      } catch (error) {
        if (!signal.aborted)
          setFailure({
            message:
              error instanceof Error
                ? error.message
                : "This sound could not be read.",
            isUnreadable: error instanceof UnreadableSoundError,
            isSilent: error instanceof NoAudioError,
          });
      } finally {
        if (job.current?.controller === controller) {
          job.current = null;
          setShare(undefined);
        }
      }
    };
    const work = run();
    job.current = { controller, work, canWait };
    return work;
  }
  /** Whether something else can use the video now. What can wait makes room. */
  function givesWay() {
    if (!job.current) return true;
    if (!job.current.canWait) return false;
    job.current.controller.abort();
    job.current = null;
    setShare(undefined);
    return true;
  }

  return {
    busy: share !== undefined,
    /** Nobody waits for it, so anything else goes first. */
    canWait,
    share: share ?? 0,
    failure,
    start,
    givesWay,
  };
}
