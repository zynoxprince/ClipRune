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
  constructor(message: string) {
    super(message);
    this.name = "SpeechStreamUnsupportedError";
  }
}

export type SpeechStreamOptions = {
  /** Source length in seconds; the stream is padded or clipped to match. */
  duration: number;
  signal: AbortSignal;
  /** Receives contiguous 16 kHz mono chunks; resolve to allow more audio. */
  onChunk: (samples: Float32Array, startFrame: number) => void | Promise<void>;
};

/** Native AAC decoding keeps its own source-size safety cap. */
const NATIVE_MAX_BYTES = 500 * 1024 * 1024;

/**
 * Decode a video's audio into 16 kHz mono chunks without holding the whole
 * track in memory. AAC-in-MP4 uses the timing-corrected native decoder; every
 * other WebCodecs-decodable codec uses a generic incremental decoder.
 */
export async function streamSpeech16k(
  source: Blob,
  options: SpeechStreamOptions,
): Promise<"native" | "generic"> {
  const { duration, signal } = options;
  signal.throwIfAborted();
  if (source.size <= NATIVE_MAX_BYTES) {
    try {
      const native = await openNativeAudioSource(source, {
        duration,
        signal,
        maxSourceBytes: NATIVE_MAX_BYTES,
        maxDurationSeconds: 86_400,
      });
      try {
        const resampler = new Mono16kResampler(native.metadata.sampleRate, {
          signal,
          onChunk: (chunk) => options.onChunk(chunk.samples, chunk.startFrame),
        });
        const mono = new Float32Array(MAX_RESAMPLER_INPUT_FRAMES);
        // Codec padding can decode a little past the declared length.
        const limit = Math.ceil(duration * native.metadata.sampleRate);
        await native.decode(async (chunk) => {
          const frames = Math.min(
            chunk.numberOfFrames,
            limit - chunk.startFrame,
          );
          if (frames <= 0) return;
          mono.fill(0, 0, frames);
          for (const plane of chunk.planes)
            for (let index = 0; index < frames; index++)
              mono[index] += plane[index] / chunk.numberOfChannels;
          await resampler.add(mono.subarray(0, frames), chunk.startFrame);
        });
        await resampler.finish(duration);
        return "native";
      } finally {
        native.dispose();
      }
    } catch (error) {
      if (!(error instanceof NativeAudioUnsupportedError)) throw error;
    }
  }
  await streamGeneric(source, options);
  return "generic";
}

async function streamGeneric(
  source: Blob,
  { duration, signal, onChunk }: SpeechStreamOptions,
) {
  const bunny = await import("mediabunny");
  const input = new bunny.Input({
    source: new bunny.BlobSource(source, { maxCacheSize: 16 * 1024 * 1024 }),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((format) => format !== bunny.HLS),
  });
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
    const rate = await track.getSampleRate();
    if (!SUPPORTED_RESAMPLER_RATES.includes(rate))
      throw new SpeechStreamUnsupportedError(
        `Audio sample rate ${rate} Hz is not supported for long videos.`,
      );
    signal.throwIfAborted();
    const resampler = new Mono16kResampler(rate, {
      signal,
      onChunk: (chunk) => onChunk(chunk.samples, chunk.startFrame),
    });
    const sink = new bunny.AudioSampleSink(track);
    const plane = new Float32Array(MAX_RESAMPLER_INPUT_FRAMES);
    const mono = new Float32Array(MAX_RESAMPLER_INPUT_FRAMES);
    // Codec padding can decode a little past the declared length.
    const limit = Math.ceil(duration * rate);
    for await (const sample of sink.samples()) {
      try {
        signal.throwIfAborted();
        const base = Math.round(sample.timestamp * rate);
        if (base >= limit) break;
        for (
          let offset = 0;
          offset < sample.numberOfFrames;
          offset += MAX_RESAMPLER_INPUT_FRAMES
        ) {
          const count = Math.min(
            MAX_RESAMPLER_INPUT_FRAMES,
            sample.numberOfFrames - offset,
            limit - (base + offset),
          );
          if (count <= 0) break;
          mono.fill(0, 0, count);
          for (let channel = 0; channel < sample.numberOfChannels; channel++) {
            sample.copyTo(plane.subarray(0, count), {
              planeIndex: channel,
              format: "f32-planar",
              frameOffset: offset,
              frameCount: count,
            });
            for (let i = 0; i < count; i++)
              mono[i] += plane[i] / sample.numberOfChannels;
          }
          await resampler.add(mono.subarray(0, count), base + offset);
        }
      } finally {
        sample.close();
      }
    }
    await resampler.finish(duration);
  } finally {
    if (!input.disposed) input.dispose();
  }
}
