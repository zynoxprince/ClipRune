import { assign } from "./assign";
import { createTransform } from "./noise-remover.js";

/**
 * Finds the same people again in the next piece of a recording, by what their
 * voices sound like on average. That is too little to tell voices apart, but
 * enough to know voices again that somebody else has told apart already.
 */

/** Samples per second of the sound that is looked at. */
const RATE = 16_000;
/** A look takes 25 ms, and there are fifty of them in a second. */
const LOOK = 0.025 * RATE;
const STEP = 0.02 * RATE;
const SIZE = 512;
const BANDS = 40;
const LOWEST = 100;
const HIGHEST = 7_600;
/** So many numbers describe the color of a sound, whatever its loudness. */
const COLORS = 19;
/** The quieter part of speech is mostly the room. */
const QUIET = 0.3;
/** More speech of one voice says nothing new, in seconds. */
const ENOUGH = 30;
/** Less than this is no more than a guess, in seconds. */
const LITTLE = 1.5;
/** Colors never vary less than this, not even in a tone. */
const LEAST_SPREAD = 0.01;
/** How far to trust that two colors do not depend on each other. */
const APART = 0.1;

export type Range = { start: number; end: number };
/** What somebody sounds like: sums that can be added to those of others. */
export type Voice = {
  /** Looks that these sums are made of. */
  looks: number;
  sums: Float64Array;
  /** Of every color with every other one. */
  products: Float64Array;
};

type Analysis = {
  window: Float64Array;
  transform: ReturnType<typeof createTransform>;
  /** For each band, where it begins and how much of each pitch it takes. */
  bands: { from: number; shares: Float64Array }[];
  /** Turns the bands into loudness and colors. */
  waves: Float64Array[];
};
let analysis: Analysis | undefined;
function prepare(): Analysis {
  const mel = (hertz: number) => 1127 * Math.log(1 + hertz / 700);
  const [low, high] = [mel(LOWEST), mel(HIGHEST)];
  const edge = (index: number) => low + ((high - low) * index) / (BANDS + 1);
  const pitches = Array.from({ length: SIZE / 2 + 1 }, (_, bin) =>
    mel((bin * RATE) / SIZE),
  );
  return {
    window: Float64Array.from(
      { length: LOOK },
      (_, at) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (at + 0.5)) / LOOK),
    ),
    transform: createTransform(SIZE),
    bands: Array.from({ length: BANDS }, (_, band) => {
      const [left, middle, right] = [band, band + 1, band + 2].map(edge);
      const from = pitches.findIndex((pitch) => pitch > left);
      const to = pitches.findIndex((pitch) => pitch >= right);
      return {
        from,
        shares: Float64Array.from(pitches.slice(from, to), (pitch) =>
          Math.min(
            (pitch - left) / (middle - left),
            (right - pitch) / (right - middle),
          ),
        ),
      };
    }),
    waves: Array.from({ length: COLORS + 1 }, (_, wave) =>
      Float64Array.from(
        { length: BANDS },
        (_, band) =>
          Math.sqrt(2 / BANDS) *
          Math.cos((Math.PI / BANDS) * (band + 0.5) * wave),
      ),
    ),
  };
}

/** Loudness and colors of the sound that starts at a sample. */
function lookAt(
  samples: Float32Array,
  start: number,
  { window, transform, bands, waves }: Analysis,
  re: Float64Array,
  im: Float64Array,
): Float64Array {
  re.fill(0);
  im.fill(0);
  for (let at = 0; at < LOOK; at++) re[at] = samples[start + at] * window[at];
  transform(re, im);
  const loudness = bands.map(({ from, shares }) => {
    let power = 1e-8;
    for (let at = 0; at < shares.length; at++) {
      const bin = from + at;
      power += shares[at] * (re[bin] * re[bin] + im[bin] * im[bin]);
    }
    return Math.log(power);
  });
  return Float64Array.from(waves, (wave) => {
    let sum = 0;
    for (let band = 0; band < BANDS; band++) sum += wave[band] * loudness[band];
    return sum;
  });
}

/** What somebody sounds like who talks in these ranges of 16 kHz sound. */
export function describeVoice(
  samples: Float32Array,
  /** In seconds. */
  ranges: readonly Range[],
): Voice {
  analysis ??= prepare();
  const total = ranges.reduce((sum, { start, end }) => sum + end - start, 0);
  const step = STEP * Math.max(1, total / ENOUGH);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const looks: Float64Array[] = [];
  for (const { start, end } of ranges) {
    const last = Math.min(samples.length, end * RATE) - LOOK;
    for (let at = Math.max(0, start * RATE); at <= last; at += step)
      looks.push(lookAt(samples, Math.round(at), analysis, re, im));
  }
  looks.sort((a, b) => b[0] - a[0]);
  const clear = looks.slice(0, Math.ceil(looks.length * (1 - QUIET)));
  const sums = new Float64Array(COLORS);
  const products = new Float64Array(COLORS * COLORS);
  for (const [, ...colors] of clear)
    for (let row = 0; row < COLORS; row++) {
      sums[row] += colors[row];
      for (let column = 0; column < COLORS; column++)
        products[row * COLORS + column] += colors[row] * colors[column];
    }
  return { looks: clear.length, sums, products };
}

/** Seconds of speech, including its quieter part. */
const secondsOf = ({ looks }: Voice) => (looks * STEP) / RATE / (1 - QUIET);

function together(one: Voice, other: Voice): Voice {
  const add = (a: Float64Array, b: Float64Array) => a.map((x, i) => x + b[i]);
  return {
    looks: one.looks + other.looks,
    sums: add(one.sums, other.sums),
    products: add(one.products, other.products),
  };
}

type Model = {
  middle: Float64Array;
  spread: Float64Array;
  /** The inverse of the spread. */
  weights: Float64Array;
};
/** Two looks are the least that can differ from each other. */
function modelOf({ looks, sums, products }: Voice): Model | undefined {
  if (looks < 2) return;
  const middle = sums.map((sum) => sum / looks);
  const spread = products.map((product, at) => {
    const row = Math.floor(at / COLORS);
    const column = at % COLORS;
    const shared = product / looks - middle[row] * middle[column];
    return row === column ? shared + LEAST_SPREAD : shared * (1 - APART);
  });
  return { middle, spread, weights: inverse(spread) };
}

/** Of a symmetric matrix that has one, such as every spread. */
function inverse(matrix: Float64Array): Float64Array {
  const left = matrix.slice();
  const right = new Float64Array(COLORS * COLORS);
  for (let at = 0; at < COLORS; at++) right[at * COLORS + at] = 1;
  for (let pivot = 0; pivot < COLORS; pivot++) {
    const scale = 1 / left[pivot * COLORS + pivot];
    for (let column = 0; column < COLORS; column++) {
      left[pivot * COLORS + column] *= scale;
      right[pivot * COLORS + column] *= scale;
    }
    for (let row = 0; row < COLORS; row++) {
      const share = left[row * COLORS + pivot];
      if (row === pivot || !share) continue;
      for (let column = 0; column < COLORS; column++) {
        left[row * COLORS + column] -= share * left[pivot * COLORS + column];
        right[row * COLORS + column] -= share * right[pivot * COLORS + column];
      }
    }
  }
  return right;
}

/** How different two voices sound. The same one is about 0. */
function distance(a: Model, b: Model): number {
  let sum = -2 * COLORS;
  for (let row = 0; row < COLORS; row++)
    for (let column = 0; column < COLORS; column++) {
      const at = row * COLORS + column;
      const apart =
        (a.middle[row] - b.middle[row]) * (a.middle[column] - b.middle[column]);
      sum +=
        a.spread[at] * b.weights[at] +
        b.spread[at] * a.weights[at] +
        apart * (a.weights[at] + b.weights[at]);
    }
  return sum / (2 * COLORS);
}
type Known = { voice: Voice; model?: Model };
type Person = Known & { number: number };
const know = (voice: Voice): Known => ({ voice, model: modelOf(voice) });
const isClear = ({ voice }: Known) => secondsOf(voice) >= LITTLE;
/** Up to which difference it is one person, by the seconds that were heard. */
const sameUpTo = (seconds: number) => 0.45 + 1.3 / seconds;
/** Few syllables say nothing, but one more person would be less likely still. */
const UNLIKELY = 0.01;
/** How much speaks for two voices being one person, or 0 if nothing does. */
function likeness(one: Known, other: Known): number {
  if (!one.model || !other.model) return UNLIKELY;
  const apart = Math.max(0, distance(one.model, other.model));
  if (!isClear(one) || !isClear(other)) return UNLIKELY / (1 + apart);
  const seconds = Math.min(secondsOf(one.voice), secondsOf(other.voice));
  return Math.max(0, sameUpTo(seconds) - apart);
}

/** Knows people again from one piece of a recording to the next. */
export function createPeople(
  /** Those who have a number already. Nobody else gets it. */
  before: ReadonlyMap<number, Voice> = new Map(),
) {
  const taken = new Set(before.keys());
  // Whoever has hardly said anything yet could be anybody.
  const known: Person[] = [...before]
    .map(([number, voice]) => ({ number, ...know(voice) }))
    .filter(isClear);
  const newNumber = () => {
    let number = 0;
    while (taken.has(number)) number++;
    taken.add(number);
    return number;
  };
  return {
    /**
     * The person each of these voices belongs to, numbered in the order in
     * which people were first heard. Voices of one piece are different people.
     */
    recognize(voices: readonly Voice[]): number[] {
      const heard = voices.map(know);
      const costs = heard.map((voice) => [
        ...known.map((who) => -likeness(voice, who)),
        // Or somebody new.
        ...voices.map(() => 0),
      ]);
      return assign(costs).map((column, index) => {
        if (costs[index][column] >= 0) {
          const number = newNumber();
          known.push({ number, ...heard[index] });
          return number;
        }
        const who = known[column];
        // A few syllables would only blur what somebody sounds like.
        if (isClear(heard[index]) || !isClear(who))
          Object.assign(who, know(together(who.voice, voices[index])));
        return who.number;
      });
    },
  };
}
