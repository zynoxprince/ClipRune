import type { AudioSample, InputAudioTrack } from "mediabunny";
import { TIMESTAMP_ROUNDING } from "./audio-packet-clock";
import { framesToRead, RUN_UP_SECONDS } from "./audio-stretches";
import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "./native-audio-source";

/** A track's sound, gapless except for what was skipped, silence filled in. */
export type AudioReader = {
  metadata: { sampleRate: number; numberOfChannels: number };
  decode: (
    consume: (chunk: NativeAudioChunk) => void | Promise<void>,
    options?: NativeAudioDecodeOptions,
  ) => Promise<unknown>;
};

export const MAX_CHUNK_FRAMES = 4096;
/** This many blocks of sound show how a decoder answers packets. */
const PROBED = 8;

/** Reads any track the browser can decode; undefined if it holds no sound. */
export async function openAudioReader(
  track: InputAudioTrack,
): Promise<AudioReader | undefined> {
  const { AudioSampleSink, EncodedPacketSink } = await import("mediabunny");
  const sounds = new AudioSampleSink(track);
  const packets = new EncodedPacketSink(track);
  // The first Vorbis packet only prepares the decoder for the second one.
  const silent = (await track.getCodec()) === "vorbis" ? 1 : 0;

  // Some decoders answer with another format than the one the file names.
  let metadata: AudioReader["metadata"] | undefined;
  const lengths: number[] = [];
  for await (const sample of sounds.samples()) {
    const { sampleRate, numberOfChannels, duration } = sample;
    sample.close();
    metadata ??= { sampleRate, numberOfChannels };
    if (lengths.push(duration) === PROBED) break;
  }
  if (!metadata) return undefined;
  const format = metadata;

  /**
   * Decoders number the sound they return as if every packet followed the one
   * before. Where a recording was joined, cut or muted, that is wrong, and all
   * the sound after it would drift from the picture. The packets know better.
   */
  async function* placedByPacket(from: number) {
    const options = { verifyKeyPackets: true };
    const near = await packets.getKeyPacket(from, options);
    const first = near ?? (await packets.getFirstKeyPacket(options));
    if (!first) return;
    // The same packet that the samples start from.
    const samples = sounds.samples(near?.timestamp);
    try {
      let skip = silent;
      for await (const { timestamp } of packets.packets(first, undefined, {
        metadataOnly: true,
      })) {
        if (skip-- > 0) continue;
        const { value: sample, done } = await samples.next();
        if (done) return;
        sample.setTimestamp(timestamp);
        yield sample;
      }
    } finally {
      await samples.return();
    }
  }
  const starts: number[] = [];
  for await (const packet of packets.packets(undefined, undefined, {
    metadataOnly: true,
  }))
    if (starts.push(packet.timestamp) > PROBED + silent) break;
  // Some decoders may collect several packets first. Those place themselves.
  const answersEveryPacket =
    lengths.filter((length, index) => {
      const spacing = starts[silent + index + 1] - starts[silent + index];
      return Math.abs(spacing - length) <= TIMESTAMP_ROUNDING;
    }).length >
    lengths.length / 2;

  return {
    metadata: format,
    async decode(
      consume,
      { startTime = 0, endTime = Infinity, skip = [], onProgress } = {},
    ) {
      const { sampleRate } = format;
      const range = [
        Math.round(startTime * sampleRate),
        Math.round(endTime * sampleRate),
      ] as const;
      for (const [start, end] of framesToRead(range, skip, sampleRate)) {
        const from = start / sampleRate - RUN_UP_SECONDS;
        await readDense(
          answersEveryPacket ? placedByPacket(from) : sounds.samples(from),
          format,
          { startTime: start / sampleRate, endTime: end / sampleRate },
          consume,
          onProgress,
        );
      }
    },
  };
}

/** Sound that is in memory already, as if it was read from a track. */
export const readerOf = (
  planes: readonly Float32Array[],
  sampleRate: number,
): AudioReader => ({
  metadata: { sampleRate, numberOfChannels: planes.length },
  async decode(consume, { startTime = 0, endTime = Infinity, skip = [] } = {}) {
    const range = [
      Math.round(startTime * sampleRate),
      Number.isFinite(endTime)
        ? Math.round(endTime * sampleRate)
        : planes[0].length,
    ] as const;
    for (const [start, end] of framesToRead(range, skip, sampleRate))
      for (let from = start; from < end; from += MAX_CHUNK_FRAMES) {
        const numberOfFrames = Math.min(MAX_CHUNK_FRAMES, end - from);
        await consume({
          startFrame: from,
          sampleRate,
          numberOfChannels: planes.length,
          numberOfFrames,
          planes: planes.map((plane) => {
            const piece = plane.subarray(from, from + numberOfFrames);
            if (piece.length === numberOfFrames) return piece;
            const filled = new Float32Array(numberOfFrames);
            filled.set(piece);
            return filled;
          }),
        });
      }
  },
});

/** Timestamps place the sound; within their rounding, samples just follow. */
export async function readDense(
  samples: AsyncIterable<AudioSample>,
  { sampleRate, numberOfChannels }: AudioReader["metadata"],
  { startTime, endTime }: { startTime: number; endTime: number },
  consume: (chunk: NativeAudioChunk) => void | Promise<void>,
  onProgress?: NativeAudioDecodeOptions["onProgress"],
) {
  const tolerance = Math.round(TIMESTAMP_ROUNDING * sampleRate);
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
      if (start >= end) break;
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
