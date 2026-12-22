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
function createFilters(from: number, to: number) {
  const reach = Math.ceil(REACH * Math.max(1, from / to));
  const width = Math.min(1, to / from);
  const phases = Math.min(MAX_PHASES, to / commonDivisor(from, to));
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

/** The same sound at another sample rate, streamed. Outside it is silence. */
export function resampleAudio(source: AudioReader, to: number): AudioReader {
  const { sampleRate: from, numberOfChannels } = source.metadata;
  if (from === to) return source;
  const filters = createFilters(from, to);
  const { reach } = filters;
  return {
    metadata: { sampleRate: to, numberOfChannels },
    async decode(
      consume,
      { startTime = 0, endTime = Infinity, onProgress } = {},
    ) {
      /** Sound that later samples still need; it starts at frame `first`. */
      const held = silence(numberOfChannels, 2 * reach + 2 + MAX_CHUNK_FRAMES);
      let first = Math.round(startTime * from) - reach;
      let filled = reach;
      let next = Math.round(startTime * to);
      let last = Math.round(endTime * to);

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
            const place = (next + count) * from;
            const fraction = (place % to) / to;
            const before = Math.floor(place / to);
            if (before + reach >= known) break;
            const weights = filters.at(fraction);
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
        const unused = Math.floor((next * from) / to) - reach + 1 - first;
        const done = Math.min(filled, Math.max(0, unused));
        for (const plane of held) plane.copyWithin(0, done, filled);
        first += done;
        filled -= done;
      };

      await source.decode(
        ({ planes, numberOfFrames }) => add(planes, numberOfFrames),
        { startTime, endTime, onProgress },
      );
      if (last === Infinity) last = Math.round(((first + filled) * to) / from);
      while (next < last) await add(null, Math.min(MAX_CHUNK_FRAMES, reach));
    },
  };
}

/** What a browser plays of surround sound on two speakers. */
function foldSurround(planes: Float32Array[]): Float32Array[] {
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
