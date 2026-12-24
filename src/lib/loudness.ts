/**
 * Loudness as people hear it, following ITU-R BS.1770: a filter that weighs
 * pitches like an ear does, and gates that keep silence out of the average.
 */

/** The unit is LUFS: decibels below the loudest a file can be. */
export const decibels = (power: number) => 10 * Math.log10(power);
export const amplitude = (db: number) => 10 ** (db / 20);
const OFFSET = -0.691;
export const loudnessOf = (power: number) => OFFSET + decibels(power);
export const powerOf = (loudness: number) => 10 ** ((loudness - OFFSET) / 10);

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** The two filters of the standard, for any sample rate. */
function weighting(sampleRate: number): [Biquad, Biquad] {
  const tangent = (frequency: number) =>
    Math.tan((Math.PI * frequency) / sampleRate);
  // A head in front of the ears lifts high pitches…
  const k = tangent(1681.974450955533);
  const q = k / 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20);
  const band = high ** 0.4996667741545416;
  const shelf = 1 + q + k * k;
  // …and nobody hears much of the lowest ones.
  const low = tangent(38.13547087602444);
  const lowQ = low / 0.5003270373238773;
  const pass = 1 + lowQ + low * low;
  return [
    {
      b0: (high + band * q + k * k) / shelf,
      b1: (2 * (k * k - high)) / shelf,
      b2: (high - band * q + k * k) / shelf,
      a1: (2 * (k * k - 1)) / shelf,
      a2: (1 - q + k * k) / shelf,
    },
    {
      b0: 1,
      b1: -2,
      b2: 1,
      a1: (2 * (low * low - 1)) / pass,
      a2: (1 - lowQ + low * low) / pass,
    },
  ];
}

/** Adds up the weighted energy of one channel as its samples stream by. */
function createEar(sampleRate: number) {
  const [shelf, pass] = weighting(sampleRate);
  /** What both filters remember. Numbers of its own keep the loop fast. */
  const memory = new Float64Array(6);
  return (samples: Float32Array, from: number, to: number) => {
    let [x1, x2, y1, y2, z1, z2] = memory;
    let energy = 0;
    for (let index = from; index < to; index++) {
      const x = Number.isFinite(samples[index]) ? samples[index] : 0;
      const y =
        shelf.b0 * x +
        shelf.b1 * x1 +
        shelf.b2 * x2 -
        shelf.a1 * y1 -
        shelf.a2 * y2;
      const z = y - 2 * y1 + y2 - pass.a1 * z1 - pass.a2 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      energy += z * z;
    }
    memory.set([x1, x2, y1, y2, z1, z2]);
    return energy;
  };
}

const WINDOW_SECONDS = 0.2;
/** Hours of video get longer windows, so that a project stays small. */
export const MAX_LOUDNESS_WINDOWS = 72_000;
/** Stored for silence; everything else is a whole number of decibels less. */
export const SILENT = 100;

/**
 * Measures a whole source as it streams by, as mono heard from two speakers.
 * The result is one number for each of many equal windows: how many decibels
 * its loudness lies below full scale.
 */
export function createLoudnessMeter(totalFrames: number, sampleRate: number) {
  const count = Math.min(
    MAX_LOUDNESS_WINDOWS,
    Math.max(1, Math.ceil(totalFrames / sampleRate / WINDOW_SECONDS)),
  );
  const ear = createEar(sampleRate);
  const levels: number[] = [];
  let consumed = 0;
  let energy = 0;
  let start = 0;
  const windowEnd = () =>
    Math.floor(((levels.length + 1) * totalFrames) / count);
  return {
    add(samples: Float32Array) {
      for (let from = 0; from < samples.length && levels.length < count;) {
        const end = windowEnd();
        const to = Math.min(samples.length, from + end - consumed);
        energy += ear(samples, from, to);
        consumed += to - from;
        from = to;
        if (consumed < end) return;
        const loudness = loudnessOf((2 * energy) / (end - start));
        levels.push(Math.round(Math.min(SILENT, Math.max(0, -loudness))));
        start = end;
        energy = 0;
      }
    },
    finish: () => levels,
  };
}

/** Quieter than this is silence, however long it lasts. */
const ABSOLUTE_GATE = powerOf(-70);

/** The loudness of consecutive windows together, or undefined for silence. */
export function overallLoudness(
  windows: readonly number[],
): number | undefined {
  const powers = windows.map(powerOf);
  // The standard looks at blocks of 0.4 seconds that overlap each other.
  const blocks =
    powers.length > 1
      ? powers.slice(1).map((power, index) => (power + powers[index]) / 2)
      : powers;
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const audible = blocks.filter((power) => power > ABSOLUTE_GATE);
  if (!audible.length) return undefined;
  const gate = mean(audible) / 10;
  return loudnessOf(mean(audible.filter((power) => power > gate)));
}

/** The loudness of decoded sound with one or two channels. */
export function measureLoudness(
  channels: readonly Float32Array[],
  sampleRate: number,
): number | undefined {
  const size = Math.round(sampleRate * WINDOW_SECONDS);
  const ears = channels.map(() => createEar(sampleRate));
  // One channel is played by both speakers.
  const share = (channels.length === 1 ? 2 : 1) / size;
  const windows: number[] = [];
  for (let at = 0; at + size <= channels[0].length; at += size) {
    let energy = 0;
    for (const [index, ear] of ears.entries())
      energy += ear(channels[index], at, at + size);
    windows.push(loudnessOf(energy * share));
  }
  return overallLoudness(windows);
}
