import { amplitude, measureLoudness } from "./loudness";
import { MIX_RATE } from "./mix-audio";
import { TARGET_LOUDNESS } from "./sound-mix";

/** The highest peak of a sound, below which others still have room. */
const HIGHEST = amplitude(-2);
/** Loudness counts parts of 0.4 seconds, which many sounds do not last. */
const LEAST_SECONDS = 0.6;

/** What makes a sound as loud as others, or as loud as its peaks allow. */
export function evenGain(
  /** At `MIX_RATE`. */
  planes: readonly Float32Array[],
  /** How much quieter it should be than others, in decibels. */
  quieter = 0,
): number {
  const least = Math.round(LEAST_SECONDS * MIX_RATE);
  const padded = planes.map((plane) => {
    if (plane.length >= least) return plane;
    const longer = new Float32Array(least);
    longer.set(plane);
    return longer;
  });
  let peak = 0;
  for (const plane of planes)
    for (const value of plane) peak = Math.max(peak, Math.abs(value));
  if (!peak) return 0;
  const loudness = measureLoudness(padded, MIX_RATE) ?? TARGET_LOUDNESS;
  return Math.min(
    amplitude(TARGET_LOUDNESS - quieter - loudness),
    HIGHEST / peak,
  );
}
