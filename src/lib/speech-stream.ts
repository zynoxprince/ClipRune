import { openAudioReader, type AudioReader } from "./audio-reader";
import {
  Mono16kResampler,
  SUPPORTED_RESAMPLER_RATES,
  MAX_RESAMPLER_INPUT_FRAMES,
} from "./audio-resampler";
import {
  NativeAudioUnsupportedError,
  openNativeAudioSource,
} from "./native-audio-source";

/** The audio cannot be streamed here; callers may try the in-memory fallback. */
export class SpeechStreamUnsupportedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SpeechStreamUnsupportedError";
  }
}

/** Receives contiguous 16 kHz mono chunks; resolve to allow more audio. */
export type SpeechConsumer = (
  samples: Float32Array,
  startFrame: number,
) => void | Promise<void>;
type Source = {
  /** Source length in seconds; the stream is padded or clipped to match. */
  duration: number;
  signal: AbortSignal;
};
export type SpeechStreamOptions = Source & { onChunk: SpeechConsumer };
/** Audio that is known to be decodable, before any of it is decoded. */
export type SpeechStream = {
  kind: "native" | "generic";
  decode: (onChunk: SpeechConsumer) => Promise<void>;
  dispose: () => void;
};

/** Native AAC decoding keeps its own source-size safety cap. */
const NATIVE_MAX_BYTES = 500 * 1024 * 1024;

/**
 * Prepare a video's audio to be decoded into 16 kHz mono chunks without ever
 * holding the whole track in memory. AAC-in-MP4 uses the timing-corrected
 * native decoder; every other WebCodecs-decodable codec uses a generic one.
 */
export async function openSpeechStream(
  source: Blob,
  options: Source,
): Promise<SpeechStream> {
  options.signal.throwIfAborted();
  if (source.size <= NATIVE_MAX_BYTES)
    try {
      return await openNativeStream(source, options);
    } catch (error) {
      if (!(error instanceof NativeAudioUnsupportedError)) throw error;
    }
  return openGenericStream(source, options);
}

export async function streamSpeech16k(
  source: Blob,
  { onChunk, ...options }: SpeechStreamOptions,
): Promise<SpeechStream["kind"]> {
  const stream = await openSpeechStream(source, options);
  try {
    await stream.decode(onChunk);
    return stream.kind;
  } finally {
    stream.dispose();
  }
}

/** Throws a NativeAudioUnsupportedError where another decoder has to do. */
async function openNativeStream(
  source: Blob,
  options: Source,
): Promise<SpeechStream> {
  const native = await openNativeAudioSource(source, {
    ...options,
    maxSourceBytes: NATIVE_MAX_BYTES,
    maxDurationSeconds: 86_400,
  });
  return {
    kind: "native",
    decode: (onChunk) => decodeSpeech(native, options, onChunk),
    dispose: native.dispose,
  };
}

async function openGenericStream(
  source: Blob,
  options: Source,
): Promise<SpeechStream> {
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
      throw new SpeechStreamUnsupportedError(
        "This video's format could not be read.",
      );
    const track = await input.getPrimaryAudioTrack();
    if (!track)
      throw new SpeechStreamUnsupportedError("This video has no audio.");
    if (!(await track.canDecode()))
      throw new SpeechStreamUnsupportedError(
        "This browser cannot decode the video's audio format.",
      );
    const reader = await openAudioReader(track);
    options.signal.throwIfAborted();
    if (!reader)
      throw new SpeechStreamUnsupportedError("This video has no audio.");
    const { sampleRate } = reader.metadata;
    if (!SUPPORTED_RESAMPLER_RATES.includes(sampleRate))
      throw new SpeechStreamUnsupportedError(
        `Audio sample rate ${sampleRate} Hz is not supported for long videos.`,
      );
    return {
      kind: "generic",
      decode: (onChunk) => decodeSpeech(reader, options, onChunk),
      dispose,
    };
  } catch (error) {
    dispose();
    options.signal.throwIfAborted();
    throw error instanceof SpeechStreamUnsupportedError
      ? error
      : new SpeechStreamUnsupportedError(
          "This video's audio could not be read.",
          { cause: error },
        );
  }
}

/** Mixes the channels and resamples, chunk by chunk. */
async function decodeSpeech(
  reader: AudioReader,
  { duration, signal }: Source,
  onChunk: SpeechConsumer,
) {
  const { sampleRate } = reader.metadata;
  const resampler = new Mono16kResampler(sampleRate, {
    signal,
    onChunk: (chunk) => onChunk(chunk.samples, chunk.startFrame),
  });
  const mono = new Float32Array(MAX_RESAMPLER_INPUT_FRAMES);
  // Codec padding can decode a little past the declared length.
  const limit = Math.ceil(duration * sampleRate);
  await reader.decode(
    async (chunk) => {
      signal.throwIfAborted();
      const frames = Math.min(chunk.numberOfFrames, limit - chunk.startFrame);
      if (frames <= 0) return;
      mono.fill(0, 0, frames);
      for (const plane of chunk.planes)
        for (let index = 0; index < frames; index++)
          mono[index] += plane[index] / chunk.numberOfChannels;
      await resampler.add(mono.subarray(0, frames), chunk.startFrame);
    },
    { endTime: duration },
  );
  await resampler.finish(duration);
}
