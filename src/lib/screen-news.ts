import { COLUMNS, ROWS } from "./screen-changes";

type Moment = { time: number };
/** The fields that change at each of many moments. */
export type Changes = readonly (readonly number[])[];

/** How often fields change around a moment. Has to be asked in their order. */
export function createWindow(
  moments: readonly Moment[],
  changes: Changes,
  before: number,
  after: number,
) {
  const counts = new Uint16Array(COLUMNS * ROWS);
  let [first, next, total] = [0, 0, 0];
  const count = (moment: number, by: number) => {
    for (const field of changes[moment]) counts[field] += by;
    total += by * changes[moment].length;
  };
  return (moment: number) => {
    const { time } = moments[moment];
    while (next < moments.length && moments[next].time <= time + after)
      count(next++, 1);
    while (moments[first].time < time - before) count(first++, -1);
    return { counts, total };
  };
}

/** Seconds before and after a moment that say what kind of change it is. */
const AROUND = 1.5;
const FAR_AROUND = 8;
/** Fields of a cursor that blinks, and of something small. */
const TINY = 2;
const SMALL = 6;
/** So many places of that size are a mouse pointer on its way. */
const ON_ITS_WAY = 5;
/** What has changed this often around a moment goes on all by itself, */
const OFTEN = 8;
/** if this share of the changes in a place is of that kind. */
const STEADY = 0.75;
/** Clocks are in the first or in one of the last rows of a screen, */
const atAnEdge = (field: number) =>
  field < COLUMNS || field >= COLUMNS * (ROWS - 2);
/** and bars to scroll with, that come and go, in the first or last column. */
const atASide = (field: number) => (field + 1) % COLUMNS < 2;

/**
 * Tells what on a screen somebody wants to see. There is a lot that changes all
 * by itself: a cursor that blinks, a clock, or something small that turns.
 */
export function newsOn(
  moments: readonly (Moment & { changed: readonly number[] })[],
): {
  /** What should not be missed. */
  changes: Changes;
  /** What is worth a closer look. */
  news: Changes;
} {
  const all = moments.map(({ changed }) => changed);
  const changes = keepGroups(moments, all, (groups, near, far) => {
    const lively = groups.filter(
      (group) =>
        !group.every(atASide) &&
        (group.length > SMALL || !isSteady(group, far.counts)),
    );
    const tiny = lively.filter(({ length }) => length <= TINY);
    const moves = tiny.flat().length >= ON_ITS_WAY;
    return lively.filter((group) => {
      if (group.length > SMALL) return true;
      if (group.length <= TINY) return moves;
      return isRepeated(group, near.counts) || !group.every(atAnEdge);
    });
  });
  const others = withoutHabits(moments, changes, habitsIn(moments, all));
  // Something small that changes once is only news next to something else.
  const news = keepGroups(moments, others, (groups, near) =>
    groups.filter(
      (group) =>
        groups.length > 1 ||
        group.length > SMALL ||
        isRepeated(group, near.counts),
    ),
  );
  return { changes, news };
}
const sumOf = (group: readonly number[], counts: Uint16Array) =>
  group.reduce((sum, field) => sum + counts[field], 0);
const isRepeated = (group: readonly number[], counts: Uint16Array) =>
  sumOf(group, counts) > group.length;
const isSteady = (group: readonly number[], counts: Uint16Array) => {
  const steady = group.filter((field) => counts[field] >= OFTEN);
  return sumOf(steady, counts) >= STEADY * sumOf(group, counts);
};

/** What changes for this share of a clip is only its background, */
const HABIT = 0.5;
/** and so is what never rests for so many seconds, */
const REST = { least: 2, most: 3 };
/** or hardly ever. Shorter clips than so many of those say nothing about it. */
const RESTLESS = 0.9;
const STRETCHES = 5;
/** Places that change mostly because of that belong to it. */
const MOSTLY = 0.5;
/** Somebody in a corner of a screen has less than this share of it. */
const CORNER = 0.25 * COLUMNS * ROWS;
/**
 * Leaves out what goes on all the time, like a film that plays on the screen,
 * or somebody who talks in a corner of it. Whoever watches has seen that, and
 * looks where something else happens.
 */
function withoutHabits(
  moments: readonly Moment[],
  changes: Changes,
  isHabit: Uint8Array,
): Changes {
  if (!isHabit.includes(1)) return changes;
  const others = keepGroups(moments, changes, (groups, { counts }) =>
    groups.filter((group) => {
      const habits = group.filter((field) => isHabit[field]);
      return sumOf(habits, counts) < MOSTLY * sumOf(group, counts);
    }),
  );
  return others.map((fields) => fields.filter((field) => !isHabit[field]));
}
/** Marks the fields that change all the time. */
function habitsIn(moments: readonly Moment[], changes: Changes): Uint8Array {
  const counts = new Uint32Array(COLUMNS * ROWS);
  const [first, last] = [moments[0]?.time, moments.at(-1)?.time];
  const length = last! - first || 0;
  const rest = Math.max(REST.least, Math.min(REST.most, length / STRETCHES));
  const all = Math.floor(length / rest + ROUNDING);
  /** In how many stretches of a clip a field changes, and in which one last. */
  const stretches = new Uint32Array(COLUMNS * ROWS);
  const latest = new Int32Array(COLUMNS * ROWS).fill(-1);
  changes.forEach((fields, moment) => {
    const stretch = Math.floor((moments[moment].time - first) / rest);
    // Something else that takes the place of everything says nothing of it.
    const isSmall = fields.length < CORNER;
    for (const field of fields) {
      counts[field]++;
      if (!isSmall || latest[field] === stretch) continue;
      latest[field] = stretch;
      stretches[field]++;
    }
  });
  return Uint8Array.from(counts, (count, field) =>
    Number(
      count >= HABIT * changes.length ||
        (all >= STRETCHES && stretches[field] >= RESTLESS * all),
    ),
  );
}
/** Seconds that are only a matter of how numbers are rounded. */
const ROUNDING = 1e-6;

/** What a camera sees moves in more than this share of all looks. */
const MOVING = 0.9;
/** Whoever talks in a corner moves this many fields around what never rests. */
const GESTURES = 2;
/**
 * Tells whether a picture never stands still, like that of a camera, or a film.
 * Somebody who talks in the corner of a screen does not count.
 */
export function neverRests(
  moments: readonly (Moment & { changed: readonly number[] })[],
): boolean {
  const changes = moments.map(({ changed }) => changed);
  const moves = (isLeftOut: (field: number) => boolean) => {
    const moving = changes.filter((fields) =>
      fields.some((field) => !isLeftOut(field)),
    );
    return moving.length > MOVING * changes.length;
  };
  return (
    moves(() => false) &&
    groupsIn(habitsIn(moments, changes))
      .map(placeAround)
      .filter(({ size }) => size < CORNER)
      .every(({ has }) => moves(has))
  );
}
/** The place that some fields are in, with some room around it. */
function placeAround(fields: readonly number[]) {
  const columns = fields.map((field) => field % COLUMNS);
  const rows = fields.map((field) => Math.floor(field / COLUMNS));
  const [left, right] = [Math.min(...columns), Math.max(...columns)];
  const [top, bottom] = [Math.min(...rows), Math.max(...rows)];
  const isIn = (at: number, from: number, to: number) =>
    at >= from - GESTURES && at <= to + GESTURES;
  return {
    size: (right - left + 1) * (bottom - top + 1),
    has: (field: number) =>
      isIn(field % COLUMNS, left, right) &&
      isIn(Math.floor(field / COLUMNS), top, bottom),
  };
}

type Window = ReturnType<ReturnType<typeof createWindow>>;
type Group = readonly number[];
/** Keeps only what belongs to those places around a moment that matter. */
function keepGroups(
  moments: readonly Moment[],
  changes: Changes,
  choose: (groups: readonly Group[], near: Window, far: Window) => Group[],
): Changes {
  const near = createWindow(moments, changes, AROUND, AROUND);
  const far = createWindow(moments, changes, FAR_AROUND, FAR_AROUND);
  return changes.map((fields, moment) => {
    const around = near(moment);
    const further = far(moment);
    if (!fields.length) return fields;
    const kept = new Uint8Array(COLUMNS * ROWS);
    for (const group of choose(groupsIn(around.counts), around, further))
      for (const field of group) kept[field] = 1;
    return fields.filter((field) => kept[field]);
  });
}
function groupsIn(counts: Uint16Array | Uint8Array): Group[] {
  const known = new Uint8Array(counts.length);
  const groups: Group[] = [];
  // Asked for every moment of a clip, so it has to be fast.
  for (let field = 0; field < counts.length; field++)
    if (counts[field] && !known[field])
      groups.push(groupAt(counts, field, known));
  return groups;
}
/** All fields that change and are next to each other. */
function groupAt(
  counts: Uint16Array | Uint8Array,
  start: number,
  known: Uint8Array,
) {
  const group = [start];
  known[start] = 1;
  for (const field of group) {
    const x = field % COLUMNS;
    const y = (field - x) / COLUMNS;
    const [left, right] = [Math.max(0, x - 1), Math.min(COLUMNS - 1, x + 1)];
    const [top, bottom] = [Math.max(0, y - 1), Math.min(ROWS - 1, y + 1)];
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++) {
        const beside = row * COLUMNS + column;
        if (!counts[beside] || known[beside]) continue;
        known[beside] = 1;
        group.push(beside);
      }
  }
  return group;
}
