import type { Sight } from "./face-framing";
import { LOOKS_PER_SECOND, timeOfLook, type Stretch } from "./face-scan";
import type { Look } from "./face-tracks";

type Range = { start: number; end: number };

/** Not even rounding makes a look out of this, in looks. */
const CRUMB = 1e-6;

/** The looks it takes to know what happens in these ranges, none of it twice. */
export function stretchesFor(
  ranges: readonly Range[],
  duration: number,
): Stretch[] {
  const final = Math.floor(duration * LOOKS_PER_SECOND + CRUMB);
  const inside = (look: number) => Math.max(0, Math.min(final, look));
  return joined(
    ranges.map(({ start, end }) => ({
      // A look on both sides shows whether the camera changes right there.
      first: inside(Math.floor(start * LOOKS_PER_SECOND + CRUMB)),
      last: inside(Math.ceil(end * LOOKS_PER_SECOND - CRUMB)),
    })),
  );
}

/** What is left to look at. It begins and ends with looks that are known. */
export function unseen(
  wanted: readonly Stretch[],
  seen: readonly Stretch[],
): Stretch[] {
  const known = joined(seen);
  return wanted.flatMap(({ first, last }) => {
    const left: Stretch[] = [];
    let at = first;
    let open = true;
    for (const stretch of known) {
      if (stretch.last < at || stretch.first > last) continue;
      if (stretch.first > at) left.push({ first: at, last: stretch.first });
      at = stretch.last;
      open = at < last;
    }
    if (open) left.push({ first: at, last });
    return left;
  });
}

/**
 * Cuts long stretches into pieces, so that what was seen can be kept before all
 * of it is through. Pieces share a look, or a camera cut between them would be
 * missed.
 */
export function piecesOf(
  stretches: readonly Stretch[],
  looks: number,
): Stretch[] {
  return stretches.flatMap(({ first, last }) => {
    const pieces: Stretch[] = [];
    let from = first;
    do pieces.push({ first: from, last: Math.min(last, from + looks) });
    while ((from += looks) < last);
    return pieces;
  });
}

/** What was seen in each of these ranges, out of everything that was seen. */
export function sightsIn(
  ranges: readonly Range[],
  looks: ReadonlyMap<number, Look>,
  cuts: ReadonlySet<number>,
): Sight[] {
  return ranges.map(({ start, end }) => {
    const [{ first, last }] = stretchesFor([{ start, end }], Infinity);
    const inside: Look[] = [];
    for (let look = first; look <= last; look++) {
      const time = timeOfLook(look);
      const found = looks.get(time);
      if (found && time >= start && time <= end) inside.push(found);
    }
    return {
      start,
      end,
      looks: inside,
      cuts: [...cuts]
        .filter((cut) => cut > start && cut < end)
        .sort((a, b) => a - b),
    };
  });
}

export function joined(stretches: readonly Stretch[]): Stretch[] {
  const result: Stretch[] = [];
  for (const { first, last } of [...stretches].sort(
    (a, b) => a.first - b.first,
  )) {
    const before = result.at(-1);
    if (before && first <= before.last)
      before.last = Math.max(before.last, last);
    else result.push({ first, last });
  }
  return result;
}
