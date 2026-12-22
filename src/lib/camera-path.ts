import { positionAt } from "./crop-motion";
import { greatest, least, median } from "./face-tracks";

/** Where the camera should look at one moment, in pixels of the source. */
export type Aim = { time: number; x: number; y: number };
/** How far a face may get away from there. */
export type Reach = { x: number; y: number };

/** Standing still for a shorter time than this would look restless. */
const HOLD_SECONDS = 1.6;
/** Shares of the reach: standing about here, and following this closely. */
const NEAR = 0.35;
const FOLLOWED = 0.5;
/** Looks on each side that tell a movement from a nod or a mistake. */
const LOOKS_BESIDE = 3;
/** Changes of direction or speed that come faster than this look jerky. */
const CALM_SECONDS = 0.7;

type Place = { x: number; y: number };
/** From one look to another. */
type Stop = Place & { from: number; to: number };

/**
 * Moves like somebody who holds a camera: it stands still as long as a face
 * stays about where it is, and follows calmly when it leaves.
 */
export function cameraPath(aims: readonly Aim[], reach: Reach): Aim[] {
  const calm = smoothed(aims, (values) => median(values));
  const path = stopsOf(calm, reach).flatMap(({ from, to, x, y }) => [
    { time: calm[from].time, x, y },
    ...(to > from ? [{ time: calm[to].time, x, y }] : []),
  ]);
  const gliding = smoothed(calm, (values) =>
    values.reduce((sum, value) => sum + value / values.length, 0),
  );
  const [first, last] = [gliding[0], gliding[gliding.length - 1]];
  if (!path.length || path[0].time > first.time) path.unshift(first);
  if (path[path.length - 1].time < last.time) path.push(last);
  return follow(path, gliding, {
    x: reach.x * FOLLOWED,
    y: reach.y * FOLLOWED,
  });
}

function smoothed(aims: readonly Aim[], middle: (values: number[]) => number) {
  return aims.map(({ time }, index) => {
    // The same number on both sides, or a movement would seem to start early.
    const side = Math.min(LOOKS_BESIDE, index, aims.length - 1 - index);
    const near = aims.slice(index - side, index + side + 1);
    return {
      time,
      x: middle(near.map(({ x }) => x)),
      y: middle(near.map(({ y }) => y)),
    };
  });
}

/** Where the camera can stand still for a while. */
function stopsOf(aims: readonly Aim[], reach: Reach): Stop[] {
  const final = aims.length - 1;
  if (extent(aims, "x").half <= reach.x && extent(aims, "y").half <= reach.y)
    return [{ from: 0, to: final, ...placeOf(aims, reach) }];
  const stops: Stop[] = [];
  for (let from = 0; from <= final;) {
    const within = (place: Place, share: number) => (aim: Aim) =>
      Math.abs(aim.x - place.x) <= reach.x * share &&
      Math.abs(aim.y - place.y) <= reach.y * share;
    let settled = from;
    while (
      settled <= final &&
      aims[settled].time - aims[from].time < HOLD_SECONDS
    )
      settled++;
    if (settled > final) break;
    const first = aims.slice(from, settled + 1);
    const here = middleOfAll(first);
    if (!first.every(within(here, NEAR))) {
      from++;
      continue;
    }
    let end = settled;
    while (end < final && within(here, 1)(aims[end + 1])) end++;
    const place = placeOf(aims.slice(from, end + 1), reach);
    // It leaves when the face does, not when it is almost out of the picture.
    let to = end;
    if (end < final)
      while (to > settled && !within(place, NEAR)(aims[to])) to--;
    stops.push({ from, to, ...place });
    from = to + 1;
  }
  return stops;
}

function extent(aims: readonly Aim[], axis: "x" | "y") {
  const values = aims.map((aim) => aim[axis]);
  const [low, high] = [least(values), greatest(values)];
  return { middle: (low + high) / 2, half: (high - low) / 2 };
}
const middleOfAll = (aims: readonly Aim[]): Place => ({
  x: median(aims.map(({ x }) => x)),
  y: median(aims.map(({ y }) => y)),
});

/** Where a face is most of the time, but never too far from where it goes. */
function placeOf(aims: readonly Aim[], reach: Reach): Place {
  const usual = middleOfAll(aims);
  const along = (axis: "x" | "y") => {
    const { middle, half } = extent(aims, axis);
    const room = reach[axis] - half;
    return Math.max(middle - room, Math.min(middle + room, usual[axis]));
  };
  return { x: along("x"), y: along("y") };
}

/** Adds points to a path until it is close enough to where it should go. */
function follow(path: Aim[], aims: readonly Aim[], close: Reach): Aim[] {
  for (;;) {
    const missing: Aim[] = [];
    let index = 0;
    for (let next = 1; next < path.length; next++) {
      const [from, to] = [path[next - 1], path[next]];
      const still = from.x === to.x && from.y === to.y;
      let worst: { aim: Aim; away: number } | undefined;
      for (; index < aims.length && aims[index].time < to.time; index++) {
        const aim = aims[index];
        if (still || aim.time <= from.time) continue;
        const at = positionAt(path, aim.time);
        const away = Math.max(
          Math.abs(at.x - aim.x) / close.x,
          Math.abs(at.y - aim.y) / close.y,
        );
        const beside = Math.min(aim.time - from.time, to.time - aim.time);
        // Better a little late than hectic, as long as the face can be seen.
        const allowed = beside < CALM_SECONDS ? 1 / FOLLOWED : 1;
        if (away > allowed && away > (worst?.away ?? 0)) worst = { aim, away };
      }
      if (worst) missing.push(worst.aim);
    }
    if (!missing.length) return path;
    path = [...path, ...missing].sort((a, b) => a.time - b.time);
  }
}
