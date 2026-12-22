import type { AudioReader } from "./audio-reader";
import {
  Mono16kResampler,
  SUPPORTED_RESAMPLER_RATES,
  MAX_RESAMPLER_INPUT_FRAMES,
} from "./audio-resampler";
import {
  openSound,
  SoundUnsupportedError,
  type OpenedSound,
} from "./open-sound";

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
export type SpeechStream = Pick<OpenedSound, "kind" | "dispose"> & {
  decode: (onChunk: SpeechConsumer) => Promise<void>;
};

/**
 * Prepare a video's audio to be decoded into 16 kHz mono chunks without ever
 * holding the whole track in memory.
 */
export async function openSpeechStream(
  source: Blob,
  options: Source,
): Promise<SpeechStream> {
  const { kind, reader, dispose } = await openSound(source, options);
  const { sampleRate } = reader.metadata;
  if (!SUPPORTED_RESAMPLER_RATES.includes(sampleRate)) {
    dispose();
    throw new SoundUnsupportedError(
      `This video's sound has an unusual sample rate of ${sampleRate} Hz.`,
    );
  }
  return {
    kind,
    decode: (onChunk) => decodeSpeech(reader, options, onChunk),
    dispose,
  };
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
