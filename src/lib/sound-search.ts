import { createFourier } from "./fourier";
import type { Range } from "./moves";
import { MARK_RATE, smoothed, type Marks } from "./sound-marks";

/** To find out where something is, this many marks in a row are one step. */
const MARKS_PER_STEP = 4;
export const STEP_RATE = MARK_RATE / MARKS_PER_STEP;
/** How many steps of a recording are compared at once. */
const BLOCK = 8192;
/** So many seconds can be looked for at once. */
export const LONGEST = 30;
/** Only the best places for a stretch are kept, and none that is so near. */
const PLACES = 3;
const NEAR_STEPS = 0.2 * STEP_RATE;
/** So many marks around a place, it may be better. */
const AROUND = 3 * MARKS_PER_STEP;
/** Nothing counts more than this, however suddenly it begins. */
const MOST = 3;

/** Where a stretch of a video may be in a recording. */
export type Place = {
  /** How many seconds later the recording has it. */
  offset: number;
  /** How much better it fits than anything else, in standard deviations. */
  fit: number;
};

export const limited = (value: number) =>
  Math.max(-MOST, Math.min(MOST, value));
/** The means of several marks at a time. */
export function inSteps(marks: Float32Array): Float32Array {
  const steps = new Float32Array(Math.floor(marks.length / MARKS_PER_STEP));
  for (let mark = 0; mark < steps.length * MARKS_PER_STEP; mark++)
    steps[Math.floor(mark / MARKS_PER_STEP)] += marks[mark] / MARKS_PER_STEP;
  return steps;
}
/** Loud and quiet moments count alike, and so do good and bad microphones. */
function evened(marks: Float32Array): Float32Array {
  const reach = 2 * MARK_RATE;
  const squares = marks.map((value) => value * value);
  const around = smoothed(smoothed(squares, reach), reach);
  return marks.map((value, index) =>
    limited(value / (Math.sqrt(around[index]) + 0.02)),
  );
}

/** Two bands of a sound at a time, because a signal has two parts. */
type Pairs = [real: Float64Array, imaginary: Float64Array][];

/** Looks in a recording for stretches of a video, of `LONGEST` at most. */
export function createSearch(video: Marks, recording: Marks) {
  const [seen, heard] = [video, recording].map(({ bands }) =>
    bands.map(evened),
  );
  const [seenSteps, heardSteps] = [seen, heard].map((bands) =>
    bands.map(inSteps),
  );
  const transform = createFourier(BLOCK);
  const most = LONGEST * STEP_RATE;
  /** So much of a block is compared with all of a stretch. */
  const own = BLOCK - most + 1;
  // A video may begin before its recording does.
  const lags = heardSteps[0].length + most;
  const blocks = Array.from({ length: Math.ceil(lags / own) }, (_, index) =>
    pairsOf(heardSteps, index * own - most, BLOCK),
  );
  const alike = new Float32Array(blocks.length * own);
  const real = new Float64Array(BLOCK);
  const imaginary = new Float64Array(BLOCK);

  function pairsOf(bands: Float32Array[], start: number, length: number) {
    const pairs: Pairs = [];
    for (let band = 0; band < bands.length; band += 2) {
      const [first, second] = [band, band + 1].map((index) => {
        const part = new Float64Array(BLOCK);
        const from = Math.max(0, start);
        if (bands[index])
          part.set(bands[index].subarray(from, start + length), from - start);
        return part;
      });
      transform(first, second);
      pairs.push([first, second]);
    }
    return pairs;
  }

  return {
    /**
     * The best places for a stretch of the video, of all that are in some part
     * of the recording, and how many these are.
     */
    find({ start, end }: Range, room: Range): { places: Place[]; of: number } {
      const first = Math.round(start * STEP_RATE);
      const length = Math.min(most, Math.round(end * STEP_RATE) - first);
      const wanted = pairsOf(seenSteps, first, length);
      for (const [index, block] of blocks.entries()) {
        real.fill(0);
        imaginary.fill(0);
        for (const [pair, [a, b]] of wanted.entries()) {
          const [c, d] = block[pair];
          for (let at = 0; at < BLOCK; at++) {
            real[at] += a[at] * c[at] + b[at] * d[at];
            imaginary[at] += a[at] * d[at] - b[at] * c[at];
          }
        }
        transform(imaginary, real);
        alike.set(real.subarray(0, own), index * own);
      }
      const [least, last] = [room.start, room.end - (end - start)].map((time) =>
        Math.max(0, Math.min(lags, Math.round(time * STEP_RATE) + most)),
      );
      const best = bestOf(alike.subarray(0, lags), least, last + 1);
      return {
        places: best.map(({ index, fit }) => ({
          offset: (index - most - first) / STEP_RATE,
          fit,
        })),
        of: Math.max(1, last - least),
      };
    },
    /** A place that was found, as exactly as possible, and how alike both are. */
    exactly({ start, end }: Range, offset: number) {
      const [first, last] = [start, end].map((time) =>
        Math.round(time * MARK_RATE),
      );
      const least = Math.round(offset * MARK_RATE) - AROUND;
      const sums = Array.from({ length: 2 * AROUND + 1 }, (_, index) => {
        const later = least + index;
        let sum = 0;
        for (const [band, marks] of seen.entries()) {
          const others = heard[band];
          const until = Math.min(last, marks.length, others.length - later);
          for (let mark = Math.max(first, -later); mark < until; mark++)
            sum += marks[mark] * others[mark + later];
        }
        return sum;
      });
      const top = sums.indexOf(Math.max(...sums.slice(1, -1)), 1);
      // The best place is somewhere between two marks.
      const curve = sums[top - 1] - 2 * sums[top] + sums[top + 1];
      const between = curve && (sums[top - 1] - sums[top + 1]) / (2 * curve);
      const weight = Math.max(1, sums[top]) ** 2;
      return { offset: (least + top + between) / MARK_RATE, weight };
    },
  };
}

/** The highest values that are apart from each other. Changes all of them. */
function bestOf(values: Float32Array, from: number, to: number) {
  let sum = 0;
  let squares = 0;
  for (let index = 0; index < values.length; index++) {
    sum += values[index];
    squares += values[index] ** 2;
  }
  const mean = sum / values.length;
  const spread = Math.sqrt(squares / values.length - mean ** 2);
  const best: { index: number; fit: number }[] = [];
  // Without anything to hear, no place is better than another.
  if (!(spread > 0)) return best;
  while (best.length < PLACES) {
    let top = from;
    for (let index = from + 1; index < to; index++)
      if (values[index] > values[top]) top = index;
    if (!(values[top] > mean)) break;
    best.push({ index: top, fit: (values[top] - mean) / spread });
    values.fill(mean, Math.max(0, top - NEAR_STEPS), top + NEAR_STEPS + 1);
  }
  return best;
}
