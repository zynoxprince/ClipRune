import type { AudioReader } from "./audio-reader";
import { createLimiter } from "./limiter";

/** A limiter has to know what came before, for so many seconds. */
const MARGIN = 1;
/** Within so many seconds, what is limited becomes what it was. */
const RETURNS_WITHIN = 0.05;

/**
 * The same sound, but never too loud for a file in some stretches of it, which
 * are given in frames. Everything else stays what it is, to the last bit.
 */
export function limitedNear(
  source: AudioReader,
  stretches: readonly (readonly [from: number, to: number])[],
): AudioReader {
  const { sampleRate, numberOfChannels } = source.metadata;
  const silence = (frames: number) =>
    Array.from({ length: numberOfChannels }, () => new Float32Array(frames));
  const margin = Math.round(MARGIN * sampleRate);
  const fade = Math.round(RETURNS_WITHIN * sampleRate);
  return {
    metadata: source.metadata,
    async decode(consume, options) {
      const limiter = createLimiter(numberOfChannels, sampleRate);
      const { delay } = limiter;
      /** The last frames, because what is limited comes later. */
      let late = silence(delay);
      /** The frame that is next, and the first one there is. */
      let read = 0;
      let first: number | undefined;

      /** The same sound, `delay` frames later. */
      const later = (planes: readonly Float32Array[]) => {
        const frames = planes[0].length;
        const lines = planes.map((plane, side) => {
          const line = new Float32Array(delay + frames);
          line.set(late[side]);
          line.set(plane, delay);
          return line;
        });
        late = lines.map((line) => line.slice(frames));
        const dry = lines.map((line) => line.slice(0, frames));
        const near = stretches.filter(
          ([from, to]) => read + frames >= from - margin && read <= to + margin,
        );
        if (!near.length) return dry;
        const limited = planes.map((plane) => plane.slice());
        limiter.process(limited);
        for (let index = 0; index < frames; index++) {
          const at = read + index - delay;
          let share = 0;
          for (const [from, to] of near) {
            const inside = Math.min(at - from, to - at) / fade + 1;
            share = Math.max(share, Math.min(1, inside));
          }
          // Where nothing was too loud, both are the very same.
          for (const [side, plane] of dry.entries())
            plane[index] += share * (limited[side][index] - plane[index]);
        }
        return dry;
      };
      const hand = async (planes: readonly Float32Array[]) => {
        first ??= read;
        const ready = later(planes);
        const frames = planes[0].length;
        const from = Math.min(frames, Math.max(0, first + delay - read));
        const startFrame = read + from - delay;
        read += frames;
        if (from === frames) return;
        await consume({
          startFrame,
          sampleRate,
          numberOfChannels,
          numberOfFrames: frames - from,
          planes: from ? ready.map((plane) => plane.slice(from)) : ready,
        });
      };
      await source.decode(({ startFrame, planes }) => {
        if (first === undefined) read = startFrame;
        return hand(planes);
      }, options);
      // What comes later has not come yet.
      if (first !== undefined) await hand(silence(delay));
    },
  };
}
