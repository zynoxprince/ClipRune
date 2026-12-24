import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";

/** Samples on each side that shape a new one, unless many get folded into it. */
const REACH = 32;
/** Shape of the window: about 90 dB between what is wanted and what is not. */
const BETA = 9;
/** Odd pairs of rates share this many filters; common ones need fewer. */
const MAX_PHASES = 4096;

const silence = (channels: number, frames: number) =>
  Array.from({ length: channels }, () => new Float32Array(frames));

function bessel(x: number) {
  let sum = 1;
  for (let term = 1, k = 1; term > sum * 1e-12; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

function commonDivisor(a: number, b: number): number {
  return b ? commonDivisor(b, a % b) : a;
}

/** Filters that read a signal between its samples without adding new pitches. */
function createFilters(
  from: number,
  to: number,
  phases = Math.min(MAX_PHASES, to / commonDivisor(from, to)),
) {
  const reach = Math.ceil(REACH * Math.max(1, from / to));
  const width = Math.min(1, to / from);
  const cache = new Map<number, Float32Array>();
  const create = (fraction: number) => {
    const weights = new Float32Array(2 * reach);
    let sum = 0;
    for (let index = 0; index < weights.length; index++) {
      const distance = index - reach + 1 - fraction;
      const angle = Math.PI * width * distance;
      const inside = Math.max(0, 1 - (distance / reach) ** 2);
      weights[index] =
        (angle ? Math.sin(angle) / angle : 1) *
        bessel(BETA * Math.sqrt(inside));
      sum += weights[index];
    }
    return weights.map((weight) => weight / sum);
  };
  return {
    reach,
    /** The filter for a place this far (0 to 1) after a sample. */
    at(fraction: number) {
      const phase = Math.round(fraction * phases);
      let weights = cache.get(phase);
      if (!weights) cache.set(phase, (weights = create(phase / phases)));
      return weights;
    },
  };
}

/** How a sound goes by while something else does. */
export type Clock = {
  /**
   * Where it is when the other one begins, in seconds. Less than zero means
   * that it has not begun yet.
   */
  from: number;
  /** How many seconds of it go by in one second of the other one. */
  pace: number;
  /** How long it is. */
  duration: number;
};

/**
 * The same sound at another sample rate, streamed. Outside it is silence. With
 * a clock, all times are those of the other one.
 */
export function resampleAudio(
  source: AudioReader,
  to: number,
  clock?: Clock,
): AudioReader {
  const { sampleRate: from, numberOfChannels } = source.metadata;
  if (from === to && !clock) return source;
  const filters = createFilters(from, to, clock ? MAX_PHASES : undefined);
  const { reach } = filters;
  const { from: begins, pace } = clock ?? { from: 0, pace: 1 };
  const ends = clock ? (clock.duration - begins) / pace : Infinity;
  /** Which place in the source belongs to a frame, in frames of that. */
  const placeOf = (frame: number) => begins * from + (frame * from * pace) / to;
  return {
    metadata: { sampleRate: to, numberOfChannels },
    async decode(consume, { startTime = 0, endTime = ends, onProgress } = {}) {
      let next = Math.round(startTime * to);
      let last = Math.round(endTime * to);
      /** Sound that later samples still need; it starts at frame `first`. */
      const held = silence(numberOfChannels, 2 * reach + 2 + MAX_CHUNK_FRAMES);
      let first = clock
        ? Math.floor(placeOf(next)) - reach + 1
        : Math.round(startTime * from) - reach;
      let filled = 0;

      const add = async (planes: Float32Array[] | null, frames: number) => {
        for (const [channel, plane] of held.entries())
          if (planes) plane.set(planes[channel], filled);
          else plane.fill(0, filled, filled + frames);
        filled += frames;
        const known = first + filled;
        while (next < last) {
          const output = silence(
            numberOfChannels,
            Math.min(MAX_CHUNK_FRAMES, last - next),
          );
          let count = 0;
          for (; count < output[0].length; count++) {
            const place = placeOf(next + count);
            const before = Math.floor(place);
            if (before + reach >= known) break;
            const weights = filters.at(place - before);
            const start = before - reach + 1 - first;
            for (let channel = 0; channel < numberOfChannels; channel++) {
              const plane = held[channel];
              let value = 0;
              for (let index = 0; index < weights.length; index++)
                value += weights[index] * plane[start + index];
              output[channel][count] = value;
            }
          }
          if (!count) break;
          await consume({
            startFrame: next,
            sampleRate: to,
            numberOfChannels,
            numberOfFrames: count,
            planes:
              count === output[0].length
                ? output
                : output.map((plane) => plane.slice(0, count)),
          });
          next += count;
        }
        const unused = Math.floor(placeOf(next)) - reach + 1 - first;
        const done = Math.min(filled, Math.max(0, unused));
        for (const plane of held) plane.copyWithin(0, done, filled);
        first += done;
        filled -= done;
      };

      const silent = async (frames: number) => {
        for (let left = frames; left > 0; left -= MAX_CHUNK_FRAMES)
          await add(null, Math.min(MAX_CHUNK_FRAMES, left));
      };
      const read = (startTime: number, endTime?: number) =>
        source.decode(
          ({ planes, numberOfFrames }) => add(planes, numberOfFrames),
          { startTime, endTime, onProgress },
        );
      if (clock) {
        // What is around it shapes the first and the last sample as well.
        const until = Math.floor(placeOf(last - 1)) + reach + 1;
        const end = Math.min(until, Math.floor(clock.duration * from));
        await silent(Math.min(-first, until - first));
        const start = first + filled;
        if (end > start)
          await read(start / from, Math.min(end / from, clock.duration));
      } else {
        await silent(reach);
        // Readers know best where their own sound ends.
        await read(startTime, endTime === Infinity ? undefined : endTime);
      }
      if (last === Infinity) last = Math.round(((first + filled) * to) / from);
      while (next < last) await silent(MAX_CHUNK_FRAMES);
    },
  };
}

/** What a browser plays of surround sound on two speakers. */
export function foldSurround(planes: readonly Float32Array[]): Float32Array[] {
  const [left, right] = planes;
  const half = Math.SQRT1_2;
  if (planes.length === 4)
    return [left, right].map((plane, side) =>
      plane.map((value, at) => (value + planes[2 + side][at]) / 2),
    );
  if (planes.length === 6)
    return [left, right].map((plane, side) =>
      plane.map(
        (value, at) => value + half * (planes[2][at] + planes[4 + side][at]),
      ),
    );
  return [left, right];
}

/** At most two channels, for speakers as most people have them. */
export function foldToStereo(source: AudioReader): AudioReader {
  if (source.metadata.numberOfChannels <= 2) return source;
  return {
    metadata: { ...source.metadata, numberOfChannels: 2 },
    decode: (consume, options) =>
      source.decode(
        (chunk) =>
          consume({
            ...chunk,
            numberOfChannels: 2,
            planes: foldSurround(chunk.planes),
          }),
        options,
      ),
  };
}

/** Everything that is heard on either side, on one. */
export function foldToMono(source: AudioReader): AudioReader {
  if (source.metadata.numberOfChannels === 1) return source;
  const { metadata, decode } = foldToStereo(source);
  return {
    metadata: { ...metadata, numberOfChannels: 1 },
    decode: (consume, options) =>
      decode(({ planes: [left, right], ...chunk }) => {
        const plane = left.map((value, at) => (value + right[at]) / 2);
        return consume({ ...chunk, numberOfChannels: 1, planes: [plane] });
      }, options),
  };
}
