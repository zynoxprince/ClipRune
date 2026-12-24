import type { Range } from "./moves";
import { SOUND_RATE } from "./waveform";

/** Peaks for every second of a sound, so that a clap can be seen in it. */
export const PEAK_RATE = 100;
/** Nothing is ever recorded that quietly, not even the noise of a cable. */
const NOTHING = 0.0001;

/** Hears a sound at `SOUND_RATE`, for somebody who looks at it from very near. */
export function createFineWave(seconds: number) {
  const size = SOUND_RATE / PEAK_RATE;
  const peaks = new Float32Array(Math.ceil(seconds * PEAK_RATE));
  let heard = 0;
  let loudest = 0;
  return {
    /** Takes samples in their order, from the beginning. */
    add(samples: Float32Array) {
      for (const sample of samples) {
        const peak = Math.abs(sample);
        const at = Math.floor(heard++ / size);
        if (peak > peaks[at]) peaks[at] = peak;
        if (peak > loudest) loudest = peak;
      }
    },
    /** From 0 to 1, which is as loud as it gets. */
    finish: () => (loudest ? peaks.map((peak) => peak / loudest) : peaks),
    /** Whether nobody could hear anything in it, however loud it gets. */
    isSilent: () => loudest < NOTHING,
  };
}

/** How high it goes in each of some equal steps between two moments. */
export function peaksBetween(
  peaks: Float32Array,
  { start, end }: Range,
  count: number,
): number[] {
  const step = ((end - start) * PEAK_RATE) / count;
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor(start * PEAK_RATE + index * step);
    const until = Math.ceil(start * PEAK_RATE + (index + 1) * step);
    const last = Math.min(peaks.length, Math.max(from + 1, until));
    let highest = 0;
    for (let at = Math.max(0, from); at < last; at++)
      highest = Math.max(highest, peaks[at]);
    return highest;
  });
}
