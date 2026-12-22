import { prepareAudioSamples } from "./audio-preparation";
import { NoAudioError } from "./no-audio-error";
import { fitsInMemory } from "./speech-limits";
import { profileSound, sketchSound, type Waveform } from "./waveform";

export type ListenRequest = { source: Blob; duration: number };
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

async function hear(source: Blob, options: ListenOptions): Promise<Waveform> {
  const { duration, signal } = options;
  try {
    return await listenInWorker(source, options);
  } catch (error) {
    if (signal.aborted || !(error instanceof ListenError)) throw error;
    // Web Audio reads a few more formats, but needs all of the audio at once.
    if (!fitsInMemory({ duration, bytes: source.size }))
      throw new Error(
        `${error.message} Re-export the video as MP4 with AAC audio to see and tighten its sound.`,
      );
    const samples = await prepareAudioSamples(source, {
      duration,
      signal,
    }).catch(() => {
      signal.throwIfAborted();
      throw new Error(
        "This browser could not decode an audio track. Try an MP4 with AAC audio.",
      );
    });
    return error.untimed ? sketchSound(samples) : profileSound(samples);
  }
}

function listenInWorker(
  source: Blob,
  { duration, signal, onProgress }: ListenOptions,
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
    worker.postMessage({ source, duration } satisfies ListenRequest);
  });
}
