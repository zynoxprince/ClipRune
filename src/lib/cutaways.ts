import { brollAlpha } from "./broll";
import {
  JUMP_SECONDS,
  keptRanges,
  momentsOf,
  outputClock,
  speedOf,
  type ClipRange,
} from "./cuts";
import type { Broll } from "./types";

type Range = { start: number; end: number };
/** Something that is on screen for a while: a picture, or a text. */
type Timed = Range & { id: string };

/** How long a new picture stays. */
const NEW_SECONDS = 3;
/** Anything shorter is gone before it is understood. */
export const SHORTEST_CUTAWAY = 0.5;
/** Room for less than this is not worth a new picture. */
const LEAST_ROOM = 1;

/** Cutaways that are seen at some point between a clip's start and its end. */
export const cutawaysIn = (
  items: readonly Broll[] | undefined,
  range?: Range,
): Broll[] =>
  (items ?? []).filter(
    ({ start, end }) => !range || (end > range.start && start < range.end),
  );

/** After its fade, which would hide a cutaway that somebody wants to see. */
const FADED_IN = 0.25;
/** Where to go to see a cutaway: nowhere, if it is fully there already. */
export function momentOf(item: Broll, time: number, clip?: Range): number {
  if (brollAlpha(item, time) === 1) return time;
  const start = Math.max(item.start, clip?.start ?? 0);
  const end = Math.min(item.end, clip?.end ?? Infinity);
  return Math.min(start + FADED_IN, (start + end) / 2);
}

/** How many decoded pictures fit into the memory of a phone. */
const NEAR = 6;
/** The cutaways around a moment. Those that come next matter most. */
export function nearestCutaways(
  items: readonly Broll[],
  time: number,
  count = NEAR,
): Broll[] {
  if (items.length <= count) return [...items];
  const away = ({ start, end }: Broll) =>
    time < start ? start - time : time < end ? 0 : (time - end) * 3;
  return [...items].sort((a, b) => away(a) - away(b)).slice(0, count);
}

/** Seconds that something from the source is on screen in the finished clip. */
export function secondsOnScreen(clip: ClipRange, { start, end }: Range) {
  const clock = outputClock(clip);
  return clock(Math.min(end, clip.end)) - clock(Math.max(start, clip.start));
}

/**
 * When a picture has been on screen for so many seconds. Shortened pauses do
 * not count, and it never stays for another moment of the video.
 */
export function endAfter(clip: ClipRange, start: number, seconds: number) {
  const all = seconds * speedOf(clip);
  let left = all;
  let end = start;
  for (const [from, to] of keptRanges(clip)) {
    if (to <= start) continue;
    const begin = Math.max(from, start);
    if (left < all && begin - end >= JUMP_SECONDS) break;
    if (to - begin >= left) return begin + left;
    left -= to - begin;
    end = to;
  }
  return end;
}

/** What is left of some ranges without other ones. */
function without(ranges: readonly Range[], taken: readonly Range[]): Range[] {
  return taken.reduce<Range[]>(
    (rest, { start, end }) =>
      rest.flatMap((range) =>
        end <= range.start || start >= range.end
          ? [range]
          : [
              { start: range.start, end: start },
              { start: end, end: range.end },
            ].filter((part) => part.end > part.start),
      ),
    [...ranges],
  );
}

/**
 * Where new pictures go: one after another from the playhead on, around those
 * that are there already. Fewer ranges mean that there is no more room.
 */
export function placeCutaways(
  clip: ClipRange,
  taken: readonly Range[],
  time: number,
  count: number,
): Range[] {
  const free = without(momentsOf(clip), taken).filter(
    (range) => secondsOnScreen(clip, range) >= LEAST_ROOM,
  );
  const placed: Range[] = [];
  let cursor = time >= clip.start && time < clip.end ? time : clip.start;
  for (const range of free)
    while (placed.length < count) {
      const start = Math.max(cursor, range.start);
      const end = Math.min(range.end, endAfter(clip, start, NEW_SECONDS));
      if (
        start >= range.end ||
        secondsOnScreen(clip, { start, end }) < LEAST_ROOM
      )
        break;
      placed.push({ start, end });
      cursor = end;
    }
  if (placed.length || !free.length || !count) return placed;
  // The playhead rests at the very end, so the last seconds have to do.
  const { start, end } = free[free.length - 1];
  return [{ start: Math.max(start, end - NEW_SECONDS * speedOf(clip)), end }];
}

/** The gap around a cutaway: from the one before it to the one after it. */
function roomFor(items: readonly Timed[], id: string, duration: number): Range {
  const own = items.find((item) => item.id === id);
  let start = 0;
  let end = duration;
  for (const other of items) {
    if (!own || other.id === id) continue;
    if (other.start < own.start) start = Math.max(start, other.end);
    else end = Math.min(end, other.start);
  }
  return {
    start: Math.min(start, own?.start ?? 0),
    end: Math.max(end, own?.end ?? 0),
  };
}
/** A dragged cutaway as a whole or by one edge, stopped by its neighbours. */
export function dragCutaway(
  items: readonly Timed[],
  id: string,
  part: "start" | "end" | "whole",
  to: number,
  duration: number,
): Range {
  const { start, end } = items.find((item) => item.id === id)!;
  const room = roomFor(items, id, duration);
  const between = (least: number, value: number, most: number) =>
    Math.max(least, Math.min(value, most));
  if (part === "start")
    return { start: between(room.start, to, end - SHORTEST_CUTAWAY), end };
  if (part === "end")
    return { start, end: between(start + SHORTEST_CUTAWAY, to, room.end) };
  const size = end - start;
  const from = between(room.start, to, room.end - size);
  return { start: from, end: from + size };
}

/** A cutaway that begins at the playhead, or nothing where another one is. */
export function startAt(
  clip: ClipRange,
  items: readonly Timed[],
  id: string,
  time: number,
): Range | undefined {
  const own = items.find((item) => item.id === id);
  if (!own) return;
  const others = items.filter((item) => item.id !== id);
  const [room] = without(momentsOf(clip), others).filter(
    ({ start, end }) => time >= start && end - time >= SHORTEST_CUTAWAY,
  );
  if (!room) return;
  const seconds = Math.max(SHORTEST_CUTAWAY, secondsOnScreen(clip, own));
  return {
    start: time,
    end: Math.min(room.end, endAfter(clip, time, seconds)),
  };
}

/** The longest that a cutaway can stay where it begins. */
export function longestStay(
  clip: ClipRange,
  items: readonly Timed[],
  id: string,
  most: number,
): number {
  const own = items.find((item) => item.id === id);
  if (!own) return most;
  const next = Math.min(
    ...items
      .filter(({ start }) => start >= own.end - 1e-6)
      .map(({ start }) => start),
    Infinity,
  );
  const end = Math.min(next, endAfter(clip, own.start, most));
  return secondsOnScreen(clip, { start: own.start, end });
}
/** In the order in which they are seen, or nothing instead of an empty list. */
export const sortCutaways = (items: readonly Broll[]) =>
  items.length ? [...items].sort((a, b) => a.start - b.start) : undefined;
