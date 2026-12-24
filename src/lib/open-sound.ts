import { openAudioReader, type AudioReader } from "./audio-reader";
import {
  NativeAudioUnsupportedError,
  openNativeAudioSource,
} from "./native-audio-source";
import { NoAudioError } from "./no-audio-error";

/** The sound cannot be streamed here; callers may try to decode all of it. */
export class SoundUnsupportedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SoundUnsupportedError";
  }
}

/** The sound of a file, known to be decodable, to be read from any moment. */
export type OpenedSound = {
  kind: "native" | "generic";
  reader: AudioReader;
  dispose: () => void;
};
type Options = {
  /** Length of the file in seconds. */
  duration: number;
  signal: AbortSignal;
};

/** Native AAC decoding keeps its own source-size safety cap. */
const NATIVE_MAX_BYTES = 500 * 1024 * 1024;

/**
 * Opens the sound of a video or a recording without decoding it. AAC in MP4
 * uses the timing-corrected native decoder; every other codec that WebCodecs
 * knows uses a generic one.
 */
export async function openSound(
  source: Blob,
  options: Options,
): Promise<OpenedSound> {
  options.signal.throwIfAborted();
  if (source.size <= NATIVE_MAX_BYTES)
    try {
      const reader = await openNativeAudioSource(source, {
        ...options,
        maxSourceBytes: NATIVE_MAX_BYTES,
        maxDurationSeconds: 86_400,
      });
      return { kind: "native", reader, dispose: reader.dispose };
    } catch (error) {
      if (!(error instanceof NativeAudioUnsupportedError)) throw error;
    }
  return openGenericSound(source, options.signal);
}

/**
 * The same, but it can be read as often as somebody wants, also several times
 * at once. What `open` gives can be read only once.
 */
export async function openRepeatedly(
  open: () => Promise<OpenedSound>,
): Promise<OpenedSound> {
  const first = await open();
  const all = new Set([first]);
  let unused: OpenedSound | undefined = first;
  let isClosed = false;
  return {
    kind: first.kind,
    reader: {
      metadata: first.reader.metadata,
      async decode(consume, options) {
        const known = unused;
        unused = undefined;
        const sound = known ?? (await open());
        all.add(sound);
        try {
          if (isClosed) throw new Error("This sound is closed.");
          return await sound.reader.decode(consume, options);
        } finally {
          all.delete(sound);
          sound.dispose();
        }
      },
    },
    dispose() {
      isClosed = true;
      for (const sound of all) sound.dispose();
    },
  };
}

async function openGenericSound(
  source: Blob,
  signal: AbortSignal,
): Promise<OpenedSound> {
  const bunny = await import("mediabunny");
  const input = new bunny.Input({
    source: new bunny.BlobSource(source, { maxCacheSize: 16 * 1024 * 1024 }),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((format) => format !== bunny.HLS),
  });
  const dispose = () => {
    if (!input.disposed) input.dispose();
  };
  try {
    if (!(await input.canRead()))
      throw new SoundUnsupportedError("This video's format could not be read.");
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new NoAudioError();
    if (!(await track.canDecode()))
      throw new SoundUnsupportedError(
        "This browser cannot decode the video's audio format.",
      );
    const reader = await openAudioReader(track);
    signal.throwIfAborted();
    if (!reader) throw new NoAudioError();
    return { kind: "generic", reader, dispose };
  } catch (error) {
    dispose();
    signal.throwIfAborted();
    throw error instanceof SoundUnsupportedError ||
      error instanceof NoAudioError
      ? error
      : new SoundUnsupportedError("This video's audio could not be read.", {
          cause: error,
        });
  }
}
