import type { Size } from "./cutout-mask";

/** How much of the picture before is kept where nobody is sure. */
const CALM = 0.5;

/**
 * The outline of somebody who does not move comes out a bit different in every
 * picture, which would flicker. What is certain is taken as it is, so nothing
 * is dragged along behind somebody who does move.
 */
export function calmDown(shares: Float32Array, before: Float32Array) {
  for (let i = 0; i < shares.length; i++) {
    const sure = 2 * shares[i] - 1;
    shares[i] += (before[i] - shares[i]) * CALM * (1 - sure * sure);
  }
}

/** How much of the parts of a picture is people. */
export type Whereabouts = { columns: number; rows: number; shares: number[] };
/** Such a part has so many points of a rough picture on each side. */
const PART = 8;
/** Points that are more likely nobody do not add up to somebody. */
const LIKELY = 0.5;

export function whereabouts(
  shares: Float32Array,
  { width, height }: Size,
): Whereabouts {
  const [columns, rows] = [width, height].map((side) => Math.ceil(side / PART));
  const sums = new Array<number>(columns * rows).fill(0);
  for (let y = 0, at = 0; y < height; y++) {
    const row = Math.floor(y / PART) * columns;
    for (let x = 0; x < width; x++, at++)
      if (shares[at] >= LIKELY) sums[row + Math.floor(x / PART)]++;
  }
  return {
    columns,
    rows,
    shares: sums.map((sum) => sum / (PART * PART)),
  };
}

/** A part of a picture, in shares of its width and height. */
export type Area = { x: number; y: number; width: number; height: number };
/** Less than this share of a view is nobody, and this much is somebody. */
const [NOBODY, SOMEBODY] = [0.004, 0.012];

/**
 * Whether somebody is seen in a part of a picture, from 0 to 1. Whoever leaves
 * it goes little by little, and so does what depends on them.
 */
export function presence(people: Whereabouts, area: Area): number {
  const { columns, rows, shares } = people;
  const across = overlaps(columns, area.x, area.width);
  const down = overlaps(rows, area.y, area.height);
  let [sum, all] = [0, 0];
  for (const [row, high] of down)
    for (const [column, wide] of across) {
      sum += shares[row * columns + column] * wide * high;
      all += wide * high;
    }
  if (!all) return 0;
  const share = (sum / all - NOBODY) / (SOMEBODY - NOBODY);
  const part = Math.max(0, Math.min(1, share));
  return part * part * (3 - 2 * part);
}
/** Which of so many equal parts a stretch goes over, and how far. */
function overlaps(count: number, from: number, size: number) {
  const [first, last] = [from * count, (from + size) * count];
  const parts: [index: number, size: number][] = [];
  for (let i = Math.max(0, Math.floor(first)); i < Math.min(count, last); i++) {
    const shared = Math.min(last, i + 1) - Math.max(first, i);
    if (shared > 0) parts.push([i, shared]);
  }
  return parts;
}
