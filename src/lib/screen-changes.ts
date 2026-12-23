/** Fields of a screen, small enough to say where something has changed. */
export const COLUMNS = 48;
export const ROWS = 27;
/** The longest side of a picture that is compared, in pixels. */
export const COMPARED_SIZE = 576;

/** What is different on a screen since the look before: the numbers of fields. */
export type ScreenLook = { time: number; changed: readonly number[] };

/**
 * Looks that are compared one after the other, by their number. A clip that
 * leaves something out jumps from the first one to the last one right away.
 */
export type Watched = { first: number; last: number; jump?: true };
export const looksOf = ({ first, last, jump }: Watched): number[] =>
  jump
    ? [first, last]
    : Array.from({ length: last - first + 1 }, (_, look) => first + look);

/**
 * Videos are not stored exactly, so nothing that differs by less than this has
 * really changed. Out of 255.
 */
const DIFFERENT = 32;
/** A single letter or the tip of a mouse pointer has this many pixels. */
const ENOUGH = 3;

/** Compares pictures of a screen that follow each other. */
export function createScreenWatch() {
  let before: Uint8Array | undefined;
  return ({ data, width, height }: ImageData): number[] => {
    const known = before?.length === width * height ? before : undefined;
    const now = known ?? new Uint8Array(width * height);
    const counts = new Uint16Array(COLUMNS * ROWS);
    for (let y = 0, at = 0; y < height; y++) {
      const row = Math.floor((y * ROWS) / height) * COLUMNS;
      for (let x = 0; x < width; x++, at++) {
        const light = lightAt(data, at * 4);
        if (!known) now[at] = light;
        else if (Math.abs(light - known[at]) > DIFFERENT)
          counts[row + Math.floor((x * COLUMNS) / width)]++;
      }
    }
    before = now;
    if (!known) return [];
    const changed: number[] = [];
    counts.forEach((count, field) => count >= ENOUGH && changed.push(field));
    // Whatever changes too slowly to be noticed adds up in the other fields.
    for (let y = 0, at = 0; y < height; y++) {
      const row = Math.floor((y * ROWS) / height) * COLUMNS;
      for (let x = 0; x < width; x++, at++)
        if (counts[row + Math.floor((x * COLUMNS) / width)] >= ENOUGH)
          now[at] = lightAt(data, at * 4);
    }
    return changed;
  };
}
/** How bright a pixel is, as people see it. */
const lightAt = (data: Uint8ClampedArray, at: number) =>
  (data[at] * 77 + data[at + 1] * 150 + data[at + 2] * 29) >> 8;
