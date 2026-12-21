/** A silent stretch of a source, in seconds. */
export type QuietRange = [start: number, end: number];

const WINDOW_SECONDS = 0.02;
/** Shorter silences belong to ordinary speech. */
const MIN_WINDOWS = 15;
/** A click or lip smack this short does not end a silence… */
const BLIP_WINDOWS = 3;
/** …when it is quiet for at least this long on both sides. */
const AROUND_BLIP_WINDOWS = 5;
export const MAX_QUIET_RANGES = 20_000;

/** Loudness is stored in half decibels above this floor, one byte each. */
const FLOOR_DB = -100;
const LEVELS = 201;
/** How far a window may rise above the background and still be background. */
const ABOVE_BACKGROUND = 5 * 2;
/** Anything this far below the voice is silence, however clean the room is. */
const BELOW_VOICE = 30 * 2;
/** Without this much room between voice and background, nothing is certain. */
const MIN_CONTRAST = 12 * 2;
/** Background noise hides how words fade out, and a little of how they start. */
const FADING_WINDOWS = 4;
const RISING_WINDOWS = 2;

/**
 * Finds silence in 16 kHz mono audio as it streams by, keeping one byte for
 * every 20 ms. Silence is judged against the recording itself: steady room
 * noise counts as silence, while constant music or wind yields nothing.
 */
export function createQuietDetector(sampleRate = 16_000) {
  const size = Math.max(1, Math.round(sampleRate * WINDOW_SECONDS));
  let levels = new Uint8Array(4096);
  let count = 0;
  let filled = 0;
  let sum = 0;
  let squares = 0;

  const close = () => {
    if (count === levels.length) {
      const larger = new Uint8Array(count * 2);
      larger.set(levels);
      levels = larger;
    }
    // Leaving out the mean ignores a constant offset from a cheap microphone.
    const mean = sum / filled;
    const power = Math.max(0, squares / filled - mean * mean);
    const level = (10 * Math.log10(power) - FLOOR_DB) * 2;
    levels[count++] = Math.max(0, Math.min(LEVELS - 1, Math.round(level)));
    filled = 0;
    sum = 0;
    squares = 0;
  };

  return {
    add(samples: Float32Array) {
      for (let index = 0; index < samples.length; index++) {
        const value = samples[index];
        if (Number.isFinite(value)) {
          sum += value;
          squares += value * value;
        }
        if (++filled === size) close();
      }
    },
    finish(): QuietRange[] {
      const seconds = (count * size + filled) / sampleRate;
      if (filled >= size / 2) close();
      return quietRanges(levels.subarray(0, count), seconds);
    },
  };
}

function quietRanges(levels: Uint8Array, seconds: number): QuietRange[] {
  const silence = silenceLevel(levels);
  if (!silence) return [];
  const { limit, noisy } = silence;
  // Runs of quiet windows, as pairs of first window and end window.
  const runs: [number, number][] = [];
  for (let index = 0; index < levels.length; index++) {
    if (levels[index] >= limit) continue;
    const last = runs[runs.length - 1];
    if (last?.[1] === index) last[1]++;
    else runs.push([index, index + 1]);
  }
  const joined: [number, number][] = [];
  for (const run of runs) {
    const last = joined[joined.length - 1];
    if (
      last &&
      run[0] - last[1] <= BLIP_WINDOWS &&
      last[1] - last[0] >= AROUND_BLIP_WINDOWS &&
      run[1] - run[0] >= AROUND_BLIP_WINDOWS
    )
      last[1] = run[1];
    else joined.push(run);
  }
  const long = joined
    .map(([from, to]): [number, number] => [
      noisy && from > 0 ? from + FADING_WINDOWS : from,
      noisy && to < levels.length ? to - RISING_WINDOWS : to,
    ])
    .filter(([from, to]) => to - from >= MIN_WINDOWS);
  const kept =
    long.length > MAX_QUIET_RANGES
      ? long
          .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))
          .slice(0, MAX_QUIET_RANGES)
          .sort((a, b) => a[0] - b[0])
      : long;
  const hundredths = (value: number) => Math.round(value * 100) / 100;
  return kept.map(([from, to]) => [
    hundredths(from * WINDOW_SECONDS),
    hundredths(
      to === levels.length ? seconds : Math.min(seconds, to * WINDOW_SECONDS),
    ),
  ]);
}

/** The level that separates voice from background, or null when none does. */
function silenceLevel(
  levels: Uint8Array,
): { limit: number; noisy: boolean } | null {
  const histogram = new Uint32Array(LEVELS);
  for (const level of levels) histogram[level]++;
  const quantile = (share: number) => {
    let rest = share * levels.length;
    for (let level = 0; level < LEVELS; level++) {
      rest -= histogram[level];
      if (rest < 0) return level;
    }
    return LEVELS - 1;
  };
  const voice = quantile(0.97);
  const background = quantile(0.1);
  const clean = voice - BELOW_VOICE;
  const limit = Math.max(background + ABOVE_BACKGROUND, clean);
  return limit <= voice - MIN_CONTRAST ? { limit, noisy: limit > clean } : null;
}
