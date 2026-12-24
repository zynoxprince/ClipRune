import { foldSurround } from "./resample";

/** One side is nearly all that is heard, if it has so much more power. */
const STRONGER = 4;
/** With less than this in common, both sides are microphones of their own. */
const ALIKE = 0.2;

/**
 * Finds out whether people should better hear both sides of a sound on both
 * sides: because a microphone was only connected to one of them, or because
 * each of them has a voice of its own.
 */
export function createSideMeter() {
  let left = 0;
  let right = 0;
  let common = 0;
  return {
    add(planes: readonly Float32Array[]) {
      const [one, other] = foldSurround(planes);
      if (!other) return;
      let [ones, others, both] = [0, 0, 0];
      for (let index = 0; index < one.length; index++) {
        const [a, b] = [one[index], other[index]];
        ones += a * a;
        others += b * b;
        both += a * b;
      }
      left += ones;
      right += others;
      common += both;
    },
    areUnlike(): boolean {
      const [quiet, loud] = left < right ? [left, right] : [right, left];
      if (!loud) return false;
      // Sides that are opposite to each other would be gone together.
      const alike = quiet && common / Math.sqrt(left * right);
      return loud > STRONGER * quiet || Math.abs(alike) < ALIKE;
    },
  };
}
