import { outputDuration, sourceClock, speedOf, type ClipRange } from "./cuts";
import { MIX_RATE } from "./mix-audio";
import { gainAt, type Gains } from "./sound-mix";
import type { Piece } from "./voice-takes";
import type { Waveform } from "./waveform";

/**
 * How loud a clip is while it plays, in so many equal steps from 0 to 1. What
 * was cut from it is not in there.
 */
export function ownWave(
  clip: ClipRange,
  { peaks, duration }: Pick<Waveform, "peaks" | "duration">,
  count: number,
  /** What is left of its sound meanwhile. */
  gains?: Gains,
): number[] {
  const step = outputDuration(clip) / count;
  const source = sourceClock(clip);
  const length = step * speedOf(clip);
  const indexAt = (time: number) => (time / duration) * peaks.length;
  return Array.from({ length: count }, (_, index) => {
    const from = source(index * step);
    const first = Math.floor(indexAt(from));
    const last = Math.max(first, Math.ceil(indexAt(from + length)) - 1);
    const peak = Math.max(0, ...peaks.slice(first, last + 1));
    return peak * (gains ? gainAt(gains, (index + 0.5) * step) : 1);
  });
}

/** Samples in one step of what is known about a voice. */
const STEP = MIX_RATE / 50;
const known = new WeakMap<Float32Array, Float32Array>();
/** The peaks of a voice, compared to its loudest one. */
function peaksOf(samples: Float32Array): Float32Array {
  const before = known.get(samples);
  if (before) return before;
  const peaks = new Float32Array(Math.ceil(samples.length / STEP));
  let loudest = 0;
  for (let index = 0; index < samples.length; index++) {
    const step = Math.floor(index / STEP);
    peaks[step] = Math.max(peaks[step], Math.abs(samples[index]));
    loudest = Math.max(loudest, peaks[step]);
  }
  if (loudest) for (let at = 0; at < peaks.length; at++) peaks[at] /= loudest;
  known.set(samples, peaks);
  return peaks;
}

/** The same for what somebody says over it. It is 0 where nobody talks. */
export function voiceWave(
  pieces: readonly Piece[],
  duration: number,
  count: number,
): number[] {
  const wave = new Array<number>(count).fill(0);
  const step = duration / count;
  for (const { take, from, at, until } of pieces) {
    const peaks = peaksOf(take.samples);
    const last = Math.min(count, Math.ceil(until / step));
    for (let index = Math.floor(at / step); index < last; index++) {
      const begins = Math.max(at, index * step) - at + from;
      const ends = Math.min(until, (index + 1) * step) - at + from;
      const first = Math.floor((begins * MIX_RATE) / STEP);
      const final = Math.ceil((ends * MIX_RATE) / STEP);
      for (let peak = first; peak < final; peak++)
        wave[index] = Math.max(wave[index], peaks[peak] ?? 0);
    }
  }
  return wave;
}
