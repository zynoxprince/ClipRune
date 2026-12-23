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
/** Clocks are in the first or in one of the last rows of a screen. */
const atAnEdge = (field: number) =>
  field < COLUMNS || field >= COLUMNS * (ROWS - 2);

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
  const changes = keepGroups(
    moments,
    moments.map(({ changed }) => changed),
    (groups, near, far) => {
      const lively = groups.filter(
        (group) => group.length > SMALL || !isSteady(group, far.counts),
      );
      const tiny = lively.filter(({ length }) => length <= TINY);
      const moves = tiny.flat().length >= ON_ITS_WAY;
      return lively.filter((group) => {
        if (group.length > SMALL) return true;
        if (group.length <= TINY) return moves;
        return isRepeated(group, near.counts) || !group.every(atAnEdge);
      });
    },
  );
  // Something small that changes once is only news next to something else.
  const news = keepGroups(moments, changes, (groups, near) =>
    groups.filter(
      (group) =>
        groups.length > 1 ||
        group.length > SMALL ||
        isRepeated(group, near.counts),
    ),
  );
  return { changes, news: withoutHabits(news) };
}
const sumOf = (group: readonly number[], counts: Uint16Array) =>
  group.reduce((sum, field) => sum + counts[field], 0);
const isRepeated = (group: readonly number[], counts: Uint16Array) =>
  sumOf(group, counts) > group.length;
const isSteady = (group: readonly number[], counts: Uint16Array) => {
  const steady = group.filter((field) => counts[field] >= OFTEN);
  return sumOf(steady, counts) >= STEADY * sumOf(group, counts);
};

/** What changes for this share of a clip is only its background. */
const HABIT = 0.5;
/**
 * Leaves out what never rests, like a film that plays on the screen. Somebody
 * who watches it has seen it, and looks where something else happens.
 */
function withoutHabits(changes: Changes): Changes {
  const counts = new Uint32Array(COLUMNS * ROWS);
  for (const fields of changes) for (const field of fields) counts[field]++;
  return changes.map((fields) =>
    fields.filter((field) => counts[field] < HABIT * changes.length),
  );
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
    const kept = new Set(
      choose(groupsIn(around.counts), around, further).flat(),
    );
    return fields.filter((field) => kept.has(field));
  });
}
function groupsIn(counts: Uint16Array): Group[] {
  const known = new Set<number>();
  const groups: Group[] = [];
  // Asked for every moment of a clip, so it has to be fast.
  for (let field = 0; field < counts.length; field++)
    if (counts[field] && !known.has(field))
      groups.push(groupAt(counts, field, known));
  return groups;
}
/** All fields that change and are next to each other. */
function groupAt(counts: Uint16Array, start: number, known: Set<number>) {
  const group = [start];
  known.add(start);
  for (const field of group) {
    const [x, y] = [field % COLUMNS, Math.floor(field / COLUMNS)];
    for (let row = Math.max(0, y - 1); row <= Math.min(ROWS - 1, y + 1); row++)
      for (
        let column = Math.max(0, x - 1);
        column <= Math.min(COLUMNS - 1, x + 1);
        column++
      ) {
        const beside = row * COLUMNS + column;
        if (!counts[beside] || known.has(beside)) continue;
        known.add(beside);
        group.push(beside);
      }
  }
  return group;
}
