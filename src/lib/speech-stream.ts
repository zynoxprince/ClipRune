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
import type { Excerpt } from "./excerpts";

/** Receives contiguous 16 kHz mono chunks; resolve to allow more audio. */
export type SpeechConsumer = (
  samples: Float32Array,
  startFrame: number,
) => void | Promise<void>;
type Source = {
  /** Source length in seconds; the stream is padded or clipped to match. */
  duration: number;
  /** Only this is wanted of it, as if there was nothing else. */
  excerpt?: Pick<Excerpt, "duration" | "stretches">;
  signal: AbortSignal;
  /** Hears its channels as they are, before they become one. */
  onPlanes?: (planes: readonly Float32Array[]) => void;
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
  { duration: whole, excerpt, signal, onPlanes }: Source,
  onChunk: SpeechConsumer,
) {
  const { sampleRate } = reader.metadata;
  const all = { start: 0, end: whole };
  const { duration, stretches } = excerpt ?? {
    duration: whole,
    stretches: [{ ...all, from: all }],
  };
  const resampler = new Mono16kResampler(sampleRate, {
    signal,
    onChunk: (chunk) => onChunk(chunk.samples, chunk.startFrame),
  });
  const mono = new Float32Array(MAX_RESAMPLER_INPUT_FRAMES);
  const runs = stretches.map(({ start, from }, index) => {
    const next = stretches.at(index + 1);
    const first = Math.round(from.start * sampleRate);
    const by = Math.round(start * sampleRate) - first;
    // Codec padding can decode a little past the declared length, but nothing
    // may reach into what comes after it.
    const end = next
      ? Math.round(next.start * sampleRate) - by
      : Math.ceil(from.end * sampleRate);
    return { first, end, by };
  });
  await reader.decode(
    async ({ startFrame, numberOfFrames, numberOfChannels, planes }) => {
      signal.throwIfAborted();
      onPlanes?.(planes);
      for (const { first, end, by } of runs) {
        const from = Math.max(first, startFrame);
        const frames = Math.min(end, startFrame + numberOfFrames) - from;
        if (frames <= 0) continue;
        mono.fill(0, 0, frames);
        for (const plane of planes)
          for (let index = 0; index < frames; index++)
            mono[index] += plane[from - startFrame + index] / numberOfChannels;
        await resampler.add(mono.subarray(0, frames), from + by);
      }
    },
    {
      startTime: stretches[0].from.start,
      endTime: stretches.at(-1)!.from.end,
      skip: stretches
        .slice(1)
        .map(({ from }, index) => [stretches[index].from.end, from.start]),
    },
  );
  await resampler.finish(duration);
}
