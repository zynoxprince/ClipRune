import type { AudioSample, InputAudioTrack } from "mediabunny";
import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "./native-audio-source";

/** A track's sound as one gapless run of frames, silence filled in. */
export type AudioReader = {
  metadata: { sampleRate: number; numberOfChannels: number };
  decode: (
    consume: (chunk: NativeAudioChunk) => void | Promise<void>,
    options?: NativeAudioDecodeOptions,
  ) => Promise<unknown>;
};

export const MAX_CHUNK_FRAMES = 4096;
/** Containers round timestamps, some to a whole millisecond. */
const ROUNDING = 0.005;
/** Decoders need a moment of sound before the first sample is right. */
const RUN_UP = 0.1;

/** Reads any track the browser can decode; undefined if it holds no sound. */
export async function openAudioReader(
  track: InputAudioTrack,
): Promise<AudioReader | undefined> {
  const { AudioSampleSink } = await import("mediabunny");
  const sink = new AudioSampleSink(track);
  // Some decoders answer with another format than the one the file names.
  let metadata: AudioReader["metadata"] | undefined;
  for await (const sample of sink.samples()) {
    const { sampleRate, numberOfChannels } = sample;
    sample.close();
    metadata = { sampleRate, numberOfChannels };
    break;
  }
  if (!metadata) return undefined;
  const format = metadata;
  return {
    metadata: format,
    decode: (consume, { startTime = 0, endTime = Infinity, onProgress } = {}) =>
      readDense(
        sink.samples(Math.max(0, startTime - RUN_UP), endTime),
        format,
        { startTime, endTime },
        consume,
        onProgress,
      ),
  };
}

/** Timestamps place the sound; within their rounding, samples just follow. */
export async function readDense(
  samples: AsyncIterable<AudioSample>,
  { sampleRate, numberOfChannels }: AudioReader["metadata"],
  { startTime, endTime }: { startTime: number; endTime: number },
  consume: (chunk: NativeAudioChunk) => void | Promise<void>,
  onProgress?: NativeAudioDecodeOptions["onProgress"],
) {
  const tolerance = Math.round(ROUNDING * sampleRate);
  const end = Math.round(endTime * sampleRate);
  let cursor = Math.round(startTime * sampleRate);
  let decodedSamples = 0;
  const deliver = async (planes: Float32Array[], numberOfFrames: number) => {
    await consume({
      startFrame: cursor,
      sampleRate,
      numberOfChannels,
      numberOfFrames,
      planes,
    });
    cursor += numberOfFrames;
  };
  const silence = async (until: number) => {
    while (cursor < until) {
      const count = Math.min(MAX_CHUNK_FRAMES, until - cursor);
      await deliver(
        Array.from({ length: numberOfChannels }, () => new Float32Array(count)),
        count,
      );
    }
  };
  /** Where the next sample starts if the sound simply goes on. */
  let expected: number | undefined;
  for await (const sample of samples) {
    try {
      if (
        sample.sampleRate !== sampleRate ||
        sample.numberOfChannels !== numberOfChannels
      )
        throw new Error("The audio changes its format in the middle.");
      const stated = Math.round(sample.timestamp * sampleRate);
      const start =
        expected !== undefined && Math.abs(stated - expected) <= tolerance
          ? expected
          : stated;
      expected = start + sample.numberOfFrames;
      onProgress?.({ sourceFrame: start, sampleRate, decodedSamples });
      decodedSamples++;
      const until = Math.min(expected, end);
      if (until <= cursor) continue;
      await silence(start);
      while (cursor < until) {
        const count = Math.min(MAX_CHUNK_FRAMES, until - cursor);
        const planes = Array.from({ length: numberOfChannels }, (_, index) => {
          const plane = new Float32Array(count);
          sample.copyTo(plane, {
            planeIndex: index,
            format: "f32-planar",
            frameOffset: cursor - start,
            frameCount: count,
          });
          return plane;
        });
        await deliver(planes, count);
      }
    } finally {
      sample.close();
    }
  }
  if (Number.isFinite(end)) await silence(end);
}
