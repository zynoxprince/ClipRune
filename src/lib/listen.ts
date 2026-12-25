import { prepareAudioSamples } from "./audio-preparation";
import { keptRanges, type ClipRange } from "./cuts";
import { excerptFrom, samplesOf, type Excerpt } from "./excerpts";
import { NoAudioError } from "./no-audio-error";
import { fitsInMemory } from "./speech-limits";
import {
  profileSound,
  sketchSound,
  SOUND_RATE,
  type Waveform,
} from "./waveform";

/** Only this is wanted of a source, as if there was nothing else. */
type Only = { excerpt?: Pick<Excerpt, "duration" | "stretches"> };
export type ListenRequest = { source: Blob; duration: number } & Only;
export type ListenResponse =
  | { type: "progress"; share: number }
  | { type: "heard"; waveform: Waveform }
  | {
      type: "failed";
      message: string;
      /** This audio can be decoded elsewhere, but not placed exactly. */
      untimed: boolean;
      /** The file has no audio at all. */
      silent?: boolean;
    };

export type ListenOptions = {
  duration: number;
  signal: AbortSignal;
  /** From 0 to 1. */
  onProgress?: (share: number) => void;
};

class ListenError extends Error {
  constructor(
    message: string,
    readonly untimed: boolean,
  ) {
    super(message);
  }
}
/** Nothing in this browser can read this sound, however often it tries. */
export class UnreadableSoundError extends Error {
  constructor() {
    super("This browser cannot read this sound.");
    this.name = "UnreadableSoundError";
  }
}

/** What was heard before, so that a batch listens to its source only once. */
const known = new WeakMap<Blob, Waveform>();

/** Hear a whole source once, for the timeline's peaks and for its silences. */
export async function listen(
  source: Blob,
  options: ListenOptions,
): Promise<Waveform> {
  options.signal.throwIfAborted();
  const waveform = known.get(source) ?? (await hear(source, options));
  known.set(source, waveform);
  return waveform;
}

/** What is heard in a clip, and which part of that the clip is. */
export type HeardClip = { waveform: Waveform; range: ClipRange };
/** Hears only what a clip shows, which takes a moment in any source. */
export async function listenToClip(
  source: Blob,
  clip: ClipRange,
  options: ListenOptions,
): Promise<HeardClip> {
  options.signal.throwIfAborted();
  const excerpt = excerptFrom(
    keptRanges(clip).map(([start, end]) => ({ start, end })),
  );
  return {
    waveform: await hear(source, { ...options, excerpt }),
    // Nothing is left out anymore, but it still plays at the same speed.
    range: { start: 0, end: excerpt.duration, speed: clip.speed },
  };
}

async function hear(
  source: Blob,
  options: ListenOptions & Only,
): Promise<Waveform> {
  const { duration, signal, excerpt } = options;
  try {
    return await listenInWorker(source, options);
  } catch (error) {
    if (signal.aborted || !(error instanceof ListenError)) throw error;
    // Web Audio reads a few more formats, but needs all of the audio at once.
    if (!fitsInMemory({ duration, bytes: source.size }))
      throw new UnreadableSoundError();
    const all = await prepareAudioSamples(source, {
      duration,
      signal,
    }).catch(() => {
      signal.throwIfAborted();
      throw new UnreadableSoundError();
    });
    const samples = excerpt ? samplesOf(all, excerpt, SOUND_RATE) : all;
    return error.untimed ? sketchSound(samples) : profileSound(samples);
  }
}

function listenInWorker(
  source: Blob,
  { duration, signal, excerpt, onProgress }: ListenOptions & Only,
): Promise<Waveform> {
  const worker = new Worker(new URL("../workers/listen.ts", import.meta.url), {
    type: "module",
    name: "cliprune-listen",
  });
  return new Promise<Waveform>((resolve, reject) => {
    const finish = () => {
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
    const fail = (error: unknown) => {
      finish();
      reject(error);
    };
    const abort = () => fail(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<ListenResponse>) => {
      if (data.type === "progress") onProgress?.(data.share);
      else if (data.type === "failed")
        fail(
          data.silent
            ? new NoAudioError()
            : new ListenError(data.message, data.untimed),
        );
      else {
        finish();
        resolve(data.waveform);
      }
    };
    worker.onerror = () =>
      fail(new ListenError("The audio reader could not start.", false));
    worker.postMessage({
      source,
      duration,
      ...(excerpt && { excerpt }),
    } satisfies ListenRequest);
  });
}
