import { missingTool } from "./connection";
import { NoAudioError } from "./no-audio-error";
import type { Fit } from "./sound-fit";
import type { Waveform } from "./waveform";

/** What is known about a sound once somebody has listened to it. */
export type HeardFile = {
  waveform: Waveform;
  /** The same from very near, see `fine-wave.ts`. */
  fine: Float32Array;
  /** Both of its sides should better be heard on both sides. */
  isUneven: boolean;
};
export type MatchRequest = { id: number } & (
  | { type: "listen"; source: Blob; duration: number }
  /** Nobody waits for the file with this number anymore. */
  | { type: "stop" }
  /** Those that were listened to before are known by their numbers. */
  | { type: "fit"; video: number; recording: number; breaks: readonly number[] }
);
export type MatchResponse = { id: number } & (
  | { type: "progress"; share: number }
  | { type: "heard"; heard: HeardFile }
  | { type: "found"; fits: Fit[] }
  /** Silent files have no sound at all, or nobody could hear it. */
  | { type: "failed"; message: string; isSilent: boolean }
);

export type SoundMatcher = ReturnType<typeof createSoundMatcher>;
/** A file that this one has listened to. */
export type Listened = HeardFile & { id: number };

/**
 * Listens to videos and to recordings, and finds out where they have the same
 * sound. It remembers what it has heard until it is closed.
 */
export function createSoundMatcher() {
  const worker = new Worker(
    new URL("../workers/match-sounds.ts", import.meta.url),
    { type: "module", name: "cliprune-match-sounds" },
  );
  type Waiting = {
    receive: (response: MatchResponse) => void;
    reject: (reason: unknown) => void;
  };
  const waiting = new Map<number, Waiting>();
  let count = 0;
  let end: { reason: unknown } | undefined;

  function close(reason: unknown = new DOMException("Closed", "AbortError")) {
    if (end) return;
    end = { reason };
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    for (const { reject } of waiting.values()) reject(reason);
    waiting.clear();
  }
  worker.onerror = () => close(new Error(missingTool("What compares sounds")));
  worker.onmessage = ({ data }: MessageEvent<MatchResponse>) => {
    const asked = waiting.get(data.id);
    if (!asked) return;
    if (data.type !== "failed") return asked.receive(data);
    waiting.delete(data.id);
    asked.reject(data.isSilent ? new NoAudioError() : new Error(data.message));
  };

  /** Sends a request, and waits until something answers it. */
  function ask<Answer>(
    make: (id: number) => MatchRequest,
    answerOf: (response: MatchResponse) => Answer | undefined,
    signal?: AbortSignal,
  ): Promise<Answer> {
    const id = count++;
    const { promise, resolve, reject } = Promise.withResolvers<Answer>();
    const over = end ?? (signal?.aborted ? signal : undefined);
    if (over) reject(over.reason);
    else {
      signal?.addEventListener("abort", () => {
        if (!waiting.delete(id)) return;
        worker.postMessage({ id, type: "stop" } satisfies MatchRequest);
        reject(signal.reason);
      });
      waiting.set(id, {
        reject,
        receive(response) {
          const answer = answerOf(response);
          if (!answer) return;
          waiting.delete(id);
          resolve(answer);
        },
      });
      worker.postMessage(make(id));
    }
    return promise;
  }

  return {
    listen: (
      source: Blob,
      {
        duration,
        signal,
        onProgress,
      }: {
        /** In seconds. */
        duration: number;
        /** Stops this one only. */
        signal?: AbortSignal;
        /** From 0 to 1. */
        onProgress?: (share: number) => void;
      },
    ) =>
      ask<Listened>(
        (id) => ({ id, type: "listen", source, duration }),
        (response) => {
          if (response.type === "progress") onProgress?.(response.share);
          if (response.type !== "heard") return;
          return { id: response.id, ...response.heard };
        },
        signal,
      ),
    /** Where a recording belongs in a video that begins anew here and there. */
    fit: (
      video: Pick<Listened, "id">,
      recording: Pick<Listened, "id">,
      breaks: readonly number[] = [],
    ) =>
      ask<Fit[]>(
        (id) => ({
          ...{ id, type: "fit" },
          ...{ video: video.id, recording: recording.id, breaks },
        }),
        (response) => (response.type === "found" ? response.fits : undefined),
      ),
    /** Nobody waits for anything anymore. */
    close: () => close(),
  };
}
