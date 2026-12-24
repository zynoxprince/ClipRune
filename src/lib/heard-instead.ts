import type { AudioReader } from "./audio-reader";
import { limitedNear } from "./limit-near";
import { atMixRate, MIX_RATE } from "./mix-audio";
import type { NativeAudioChunk } from "./native-audio-source";
import { chunksOf } from "./pull-sound";
import type { Fit } from "./sound-fit";
import { HALF_FADE } from "./splice";

/** A recording of what a video shows, made with another microphone. */
export type Separate = {
  /** It can be read more than once, and has any rate. */
  sound: AudioReader;
  /** In seconds. */
  duration: number;
  /** Where it is heard. */
  fits: readonly Fit[];
  /** How much louder it gets. */
  gain: number;
};

const silence = (channels: number, frames: number) =>
  Array.from({ length: channels }, () => new Float32Array(frames));
/** What a side hears of a sound. Both hear the same if it has only one. */
const sideOf = (planes: readonly Float32Array[], side: number) =>
  planes[Math.min(side, planes.length - 1)];

/** Reads a sound at `MIX_RATE` along with another one, between two frames. */
function readAlong(sound: AudioReader, first: number, last: number) {
  const chunks = chunksOf(sound, {
    startTime: first / MIX_RATE,
    endTime: last / MIX_RATE,
  });
  let chunk: NativeAudioChunk | undefined;
  let used = 0;
  return {
    /** The next frames of it. */
    async next(frames: number): Promise<Float32Array[]> {
      const planes = silence(sound.metadata.numberOfChannels, frames);
      for (let filled = 0; filled < frames;) {
        if (used === (chunk?.numberOfFrames ?? 0)) {
          chunk = (await chunks.next()).value ?? undefined;
          used = 0;
        }
        if (!chunk) break;
        const until = Math.min(chunk.numberOfFrames, used + frames - filled);
        for (const [side, plane] of planes.entries())
          plane.set(chunk.planes[side].subarray(used, until), filled);
        filled += until - used;
        used = until;
      }
      return planes;
    },
    close: () => chunks.return(),
  };
}

/**
 * The sound of a video with separate recordings in its place, wherever there
 * are any. Everywhere else it stays what it is.
 */
export function heardInstead(
  /** At `MIX_RATE`. */
  source: AudioReader,
  separate: readonly Separate[],
  {
    left,
    seconds,
  }: {
    /** What is left of its own sound meanwhile, from 0 to 1. */
    left: number;
    /** How long the video is. */
    seconds: number;
  },
): AudioReader {
  const frame = (time: number) => Math.round(time * MIX_RATE);
  const half = frame(HALF_FADE);
  const total = frame(seconds);
  const pieces = separate.flatMap(({ sound, duration, fits, gain }) =>
    fits.map(({ start, end, from, pace }) => {
      // Nothing has to take its place before a video begins, nor afterwards.
      const begins = frame(start) > 0 ? frame(start) : -Infinity;
      const ends = frame(end) < total ? frame(end) : Infinity;
      const clock = { from: from - start * pace, pace, duration };
      return {
        ...{ sound: atMixRate(sound, clock), gain, begins, ends },
        first: Math.max(0, begins - half),
        last: Math.min(total, ends + half),
      };
    }),
  );
  const numberOfChannels = Math.max(
    source.metadata.numberOfChannels,
    ...pieces.map(({ sound }) => sound.metadata.numberOfChannels),
  );
  const mixed: AudioReader = {
    metadata: { sampleRate: MIX_RATE, numberOfChannels },
    async decode(consume, options) {
      const open = new Map<object, ReturnType<typeof readAlong>>();
      try {
        await source.decode(async (chunk) => {
          const { startFrame, numberOfFrames } = chunk;
          const planes = silence(numberOfChannels, numberOfFrames);
          /** How much of what is heard comes from recordings, or even more. */
          const covered = new Float32Array(numberOfFrames);
          for (const piece of pieces) {
            const { sound, gain, begins, ends, first, last } = piece;
            const from = Math.max(startFrame, first);
            const to = Math.min(startFrame + numberOfFrames, last);
            if (from >= to) continue;
            const reading = open.get(piece) ?? readAlong(sound, from, last);
            open.set(piece, reading);
            const recorded = await reading.next(to - from);
            // Two that meet are as loud together as one of them alone.
            const shares = recorded[0].map((_, index) => {
              const at = from + index + 0.5;
              const inside = Math.min(at - begins, ends - at) / half;
              return Math.min(1, (inside + 1) / 2);
            });
            const offset = from - startFrame;
            for (const [index, share] of shares.entries())
              covered[offset + index] += share;
            for (const [side, plane] of planes.entries()) {
              const heard = sideOf(recorded, side);
              for (let index = 0; index < heard.length; index++)
                plane[offset + index] += shares[index] * gain * heard[index];
            }
            if (to < last) continue;
            open.delete(piece);
            await reading.close();
          }
          for (const [side, plane] of planes.entries()) {
            const own = sideOf(chunk.planes, side);
            for (let index = 0; index < numberOfFrames; index++)
              plane[index] +=
                (1 - (1 - left) * Math.min(1, covered[index])) * own[index];
          }
          await consume({ ...chunk, numberOfChannels, planes });
        }, options);
      } finally {
        await Promise.all([...open.values()].map((reading) => reading.close()));
      }
    },
  };
  return limitedNear(
    mixed,
    pieces.map(({ first, last }) => [first, last]),
  );
}
