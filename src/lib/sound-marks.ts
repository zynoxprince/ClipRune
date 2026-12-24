import { createBandPass } from "./band-pass";
import { SOUND_RATE } from "./waveform";

/** How many of them there are for every second of a sound. */
export const MARK_RATE = 200;
const FRAME = SOUND_RATE / MARK_RATE;
/** Where voices and most other things have something to say, in Hertz. */
const BANDS = [
  [250, 500],
  [500, 1000],
  [1000, 2000],
  [2000, 3500],
  [3500, 6000],
] as const;
/** What is left where nothing is heard at all. */
const FLOOR = 1e-10;
/** Seconds in which a sound gets louder. Echoes in a room take longer. */
const RISE = 0.02;

/**
 * How fast a sound gets louder, in a few bands of frequencies. A microphone far
 * away hears that nearly like one that is close, while it makes everything else
 * of a sound unlike: its echoes, its color, and how loud it is.
 */
export type Marks = {
  /** One list for each band, with `MARK_RATE` values per second. */
  bands: Float32Array[];
};

/** Listens to a sound at `SOUND_RATE`, piece by piece, from its beginning. */
export function createMarks(seconds: number) {
  const length = Math.ceil(seconds * MARK_RATE);
  const filters = BANDS.map(([low, high]) => createBandPass(low, high));
  const powers = BANDS.map(() => new Float32Array(length));
  const passed = new Float64Array(FRAME);
  const sums = new Float64Array(BANDS.length);
  let index = 0;
  let filled = 0;

  return {
    add(samples: Float32Array) {
      for (let at = 0; at < samples.length;) {
        const until = Math.min(samples.length, at + FRAME - filled);
        const piece = samples.subarray(at, until);
        for (const [band, filter] of filters.entries()) {
          filter(piece, passed);
          let sum = 0;
          for (let place = 0; place < piece.length; place++)
            sum += passed[place] * passed[place];
          sums[band] += sum;
        }
        filled += until - at;
        at = until;
        if (filled < FRAME) continue;
        for (const [band, power] of powers.entries())
          power[index] = sums[band] / FRAME;
        sums.fill(0);
        filled = 0;
        index++;
      }
    },
    finish: (): Marks => ({ bands: powers.map(rises) }),
  };
}

/** The mean of what is around each value, `reach` values on both sides. */
export function smoothed(values: Float32Array, reach: number): Float32Array {
  const { length } = values;
  const result = new Float32Array(length);
  let sum = 0;
  let count = 0;
  for (let index = -reach; index < length; index++) {
    const [next, last] = [index + reach, index - reach - 1];
    if (next < length) {
      sum += values[next];
      count++;
    }
    if (last >= 0) {
      sum -= values[last];
      count--;
    }
    if (index >= 0) result[index] = sum / count;
  }
  return result;
}

/** How much louder it gets at each moment, given how loud it is. */
function rises(power: Float32Array): Float32Array {
  const calm = smoothed(smoothed(power, 2), 2).map((value) =>
    Math.log(value + FLOOR),
  );
  const back = RISE * MARK_RATE;
  const louder = calm.map((value, index) =>
    index < back ? 0 : Math.max(0, value - calm[index - back]),
  );
  // What goes on for longer is no beginning of anything.
  const around = smoothed(smoothed(louder, MARK_RATE / 2), MARK_RATE / 2);
  return louder.map((value, index) => value - around[index]);
}
