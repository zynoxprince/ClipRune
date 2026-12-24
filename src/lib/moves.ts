import { partRanges, rangeAt, startsOf, type Parts } from "./parts";
import type { Chapter } from "./types";

export type Range = { start: number; end: number };
/** A file that comes into a project. */
export type Newcomer = {
  name: string;
  duration: number;
  title?: string;
  /** Those that it has already. */
  chapters?: readonly Omit<Chapter, "id">[];
};
/** What a source is made of from now on: its parts by their number, and files. */
export type Arrangement = readonly (number | Newcomer)[];

/** Where a part of a source is now. */
export type Place = Range & {
  /** Where it was before. Absent for what has just come in. */
  from?: Range;
};
/** How the parts of a source change places. */
export type Moves = {
  /** All of them where they were, in that order. */
  before: readonly Range[];
  /** Those that are still there, and new ones, in their order now. */
  places: readonly Place[];
};

/** Where every part begins in its file, and how long it is. */
export function slicesOf(source: Parts): { from: number; duration: number }[] {
  const starts = partRanges(source).map(({ start }) => start);
  return starts.map((from, index) => ({
    from,
    duration: (starts[index + 1] ?? source.duration) - from,
  }));
}

/** Where everything goes for a new arrangement of a source. */
export function movesFor(
  source: Parts,
  order: Arrangement,
  /** What the finished file has, which can be a tiny bit less. */
  duration = Infinity,
): Moves {
  const before = partRanges(source);
  const slices = slicesOf(source);
  const starts = startsOf(
    order.map((item) =>
      typeof item === "number" ? slices[item].duration : item.duration,
    ),
  );
  const after = partRanges({
    parts: order.map((_, index) => ({ start: starts[index] })),
    duration: Math.min(duration, starts[order.length]),
  });
  return {
    before,
    places: order.map((item, index) => ({
      ...after[index],
      ...(typeof item === "number" && { from: before[item] }),
    })),
  };
}

/** The way back. What was left out is new then, and what was new is gone. */
export function movesBack({ before, places }: Moves): Moves {
  return {
    before: places,
    places: before.map(({ start, end }, index) => {
      const from = places.find((place) => place.from === before[index]);
      return { start, end, ...(from && { from }) };
    }),
  };
}

/** Where the part is now that was seen at some moment before, if it is there. */
export const placeOf = (
  { before, places }: Moves,
  time: number,
): Place | undefined => {
  const from = rangeAt(before, time);
  return places.find((place) => place.from === from);
};

/** The parts that still follow each other like before, as one run of them. */
export function runsOf({ before, places }: Moves): Place[][] {
  const runs: Place[][] = [];
  let next: Range | undefined;
  for (const place of places) {
    if (place.from && place.from === next) runs.at(-1)!.push(place);
    else runs.push([place]);
    next = place.from && before[before.indexOf(place.from) + 1];
  }
  return runs;
}

/** Adding and subtracting leaves errors that nobody needs to keep. */
const exact = (time: number) => Math.round(time * 1e6) / 1e6;
/** When something is seen now that was seen in a part of the source before. */
export function movedTime({ start, end, from }: Place, time: number): number {
  if (!from || time >= from.end) return end;
  const by = start - from.start;
  return Math.max(start, Math.min(end, by ? exact(time + by) : time));
}

/** When that is seen now which was seen at a moment before, if it is there. */
export function momentAfter(moves: Moves, time: number): number | undefined {
  const place = placeOf(moves, time);
  return place && movedTime(place, time);
}

/** The parts of a source are this far apart. Nothing is seen in between. */
const GAP = 0.0015;
/** The same stretches, in one piece where nothing is between them. */
export function connected(ranges: readonly Range[]): Range[] {
  const pieces: Range[] = [];
  for (const { start, end } of ranges) {
    const last = pieces.at(-1);
    if (last && start - last.end < GAP) last.end = Math.max(last.end, end);
    else pieces.push({ start, end });
  }
  return pieces;
}
/** Where all of a stretch is now, in the new order. */
export const movedRanges = (
  { places }: Moves,
  { start, end }: Range,
): Range[] =>
  connected(
    places.flatMap((place) => {
      if (!place.from) return [];
      const first = Math.max(start, place.from.start);
      const last = Math.min(end, place.from.end);
      return last - first < GAP
        ? []
        : [{ start: movedTime(place, first), end: movedTime(place, last) }];
    }),
  );
