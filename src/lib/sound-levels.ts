/**
 * How loud a recording is, twenty times a second, for pictures that move with
 * it. One character stands for each moment, so that hours of it stay small.
 */
export const LEVELS_PER_SECOND = 20;
const SYMBOLS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Decibels below full scale of the quietest symbol. */
const FLOOR = SYMBOLS.length - 1;

/** Hears samples in their order and writes down their level. */
export function createLevelMeter(sampleRate: number) {
  const size = Math.max(1, Math.round(sampleRate / LEVELS_PER_SECOND));
  const symbols: string[] = [];
  let energy = 0;
  let count = 0;
  const close = () => {
    const level = 10 * Math.log10(energy / count + 1e-10);
    symbols.push(
      SYMBOLS[Math.round(Math.max(0, Math.min(FLOOR, level + FLOOR)))],
    );
    energy = 0;
    count = 0;
  };
  return {
    add(samples: Float32Array) {
      for (const sample of samples) {
        if (Number.isFinite(sample)) energy += sample * sample;
        if (++count === size) close();
      }
    },
    finish() {
      if (count) close();
      return symbols.join("");
    },
  };
}

/** Quieter than the loud parts by this many decibels counts as silence. */
const RANGE = 30;
/** This share of what is heard at all is not loud. */
const LOUD = 0.9;
/** The levels of a recording from 0, silent, to 1, as loud as it gets. */
export function readLevels(text: string): Float32Array {
  if (memo?.text !== text) memo = { text, levels: decode(text) };
  return memo.levels;
}
/** Every frame of a video asks for the same recording. */
let memo: { text: string; levels: Float32Array } | undefined;

function decode(text: string) {
  const levels = Uint8Array.from(text, (symbol) => SYMBOLS.indexOf(symbol));
  const counts = new Uint32Array(SYMBOLS.length);
  for (const level of levels) counts[level]++;
  // Silence says nothing about how loud somebody speaks.
  counts[0] = 0;
  let quieter = counts.reduce((sum, count) => sum + count, 0) * LOUD;
  let loud = 0;
  while (loud < FLOOR && (quieter -= counts[loud]) > 0) loud++;
  return Float32Array.from(levels, (level) =>
    level ? Math.max(0, Math.min(1, 1 - (loud - level) / RANGE)) : 0,
  );
}

/** The level at a moment of the source, without steps between two values. */
export function levelAt(levels: Float32Array, time: number): number {
  const place = time * LEVELS_PER_SECOND - 0.5;
  const index = Math.floor(place);
  const before = levels[index] ?? 0;
  return before + ((levels[index + 1] ?? 0) - before) * (place - index);
}
