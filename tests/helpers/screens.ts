import type { Seen } from "../../src/lib/direct-views";
import { COLUMNS, ROWS, type ScreenLook } from "../../src/lib/screen-changes";

/** All fields between two columns and two rows, both of them included. */
export const fields = (
  [left, right]: readonly [number, number],
  [top, bottom]: readonly [number, number],
): number[] =>
  Array.from({ length: bottom - top + 1 }, (_, row) =>
    Array.from(
      { length: right - left + 1 },
      (_, column) => (top + row) * COLUMNS + left + column,
    ),
  ).flat();
export const EVERYTHING = fields([0, COLUMNS - 1], [0, ROWS - 1]);

/** What changes at a moment. Several of them can happen at once. */
type Happening = (time: number, look: number) => readonly number[];
/** Looks at a screen on which some things happen, five times a second. */
export const looksAt = (
  seconds: number,
  ...happenings: Happening[]
): ScreenLook[] =>
  Array.from({ length: seconds * 5 + 1 }, (_, look) => {
    const time = look / 5;
    const changed = happenings.flatMap((happens) => happens(time, look));
    return { time, changed: [...new Set(changed)] };
  });

const during =
  (from: number, to: number, happens: Happening): Happening =>
  (time, look) =>
    time >= from - 1e-9 && time <= to + 1e-9 ? happens(time, look) : [];
/** Something that changes once. */
export const once = (time: number, changed: readonly number[]) =>
  during(time, time, () => changed);
/** Something that changes all the time for a while. */
export const always = (from: number, to: number, changed: readonly number[]) =>
  during(from, to, () => changed);
/** Text that somebody writes from left to right, a field in half a second. */
export const typing = (
  from: number,
  to: number,
  { column, row }: { column: number; row: number },
) =>
  during(from, to, (time) => {
    const at = column + Math.floor((time - from) * 2);
    return fields([at, at + 1], [row, row]);
  });
/** A cursor that waits for more. */
export const blinking =
  (field: number): Happening =>
  (_, look) =>
    look % 5 === 0 || look % 5 === 3 ? [field] : [];
/** A pointer that moves from one place to another. */
export const pointing = (
  from: number,
  to: number,
  [x0, y0]: readonly [number, number],
  [x1, y1]: readonly [number, number],
) =>
  during(from, to, (time) => {
    const way = (at: number) => {
      const share = Math.max(0, Math.min(1, (at - from) / (to - from)));
      return (
        Math.round(y0 + (y1 - y0) * share) * COLUMNS +
        Math.round(x0 + (x1 - x0) * share)
      );
    };
    return [way(time - 0.2), way(time)];
  });

type Range = { start: number; end: number };
/** What is known about a screen, up to some moment. */
export const screenWith = (
  looks: readonly ScreenLook[],
  known = Infinity,
): Required<Seen>["screen"] => ({
  knows: (clips) => clips.flat().every(({ end }) => end <= known),
  changes: (parts) =>
    parts.flatMap(({ start, end }: Range, index) => {
      const within = (start: number, end: number) =>
        looks.filter(({ time }) => time >= start && time <= end);
      const [first, ...others] = within(start, end);
      // After a part that is left out, everything in it is new.
      const missed = index ? within(parts[index - 1].end, start) : [];
      const changed = [...missed, first].flatMap(({ changed }) => changed);
      return [{ ...first, changed: [...new Set(changed)] }, ...others];
    }),
});
