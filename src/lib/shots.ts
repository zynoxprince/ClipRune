import { followFaces, greatest, type Look, type Person } from "./face-tracks";

/** What there is to see in one stretch of the source. */
export type Sight = {
  start: number;
  end: number;
  looks: readonly Look[];
  /** When the camera changes: the first picture of each new shot. */
  cuts: readonly number[];
};
/** What one camera shows without a cut. */
export type Shot = { start: number; end: number; looks: readonly Look[] };

/** Between the last point of one shot and the first of the next, in seconds. */
export const JUMP = 0.0002;
/** Smaller faces than this share of the biggest belong to bystanders. */
const BYSTANDER = 0.45;
/** Somebody has to be there for this share of a shot, or this many seconds. */
const PRESENT_SHARE = 0.2;
const PRESENT_SECONDS = 2;

export function shotsOf({ start, end, looks, cuts }: Sight): Shot[] {
  const edges = [start, ...cuts.filter((cut) => cut > start && cut < end), end];
  let at = 0;
  return edges.slice(1).map((to, index) => {
    const from = at;
    if (to === end) at = looks.length;
    while (at < looks.length && looks[at].time < to - JUMP) at++;
    return { start: edges[index], end: to, looks: looks.slice(from, at) };
  });
}

/** Leaves out bystanders, and faces that are only there for a moment. */
export function worthShowing(looks: readonly Look[]): Person[] {
  const people = followFaces(looks);
  const times = looks.map(({ time }) => time);
  const each = times.length > 1 ? (times.at(-1)! - times[0]) / times.length : 1;
  const enough = Math.min(looks.length * PRESENT_SHARE, PRESENT_SECONDS / each);
  const there = people.filter(({ seen }) => seen.size >= enough);
  const biggest = greatest(there.map(({ width }) => width));
  return there.filter(({ width }) => width >= biggest * BYSTANDER);
}

/** Somebody who leaves and comes back elsewhere does not count twice. */
export function atOnce(people: readonly Person[]) {
  const counts = new Map<number, number>();
  for (const { seen } of people)
    for (const look of seen.keys())
      counts.set(look, (counts.get(look) ?? 0) + 1);
  return Math.max(0, greatest([...counts.values()]));
}

/** The look at which somebody was seen that is closest to this one. */
export function closest<T>(seen: ReadonlyMap<number, T>, index: number) {
  return [...seen].reduce((best, entry) =>
    Math.abs(entry[0] - index) < Math.abs(best[0] - index) ? entry : best,
  );
}
