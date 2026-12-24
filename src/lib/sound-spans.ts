/** A sound that goes on for some time, and what speaks for it. */
export type Traced = {
  /** The first step at which it could be there. */
  first: number;
  /** All that speaks for it from there on, up to each step. */
  proof: Float64Array;
  /** Steps for which nothing can be heard before the next one begins. */
  lost: number;
};
export type Span = { start: number; end: number; proof: number };

/** What has to speak for it that one sound goes over into the next one… */
const CHANGE = 10;
/** …and that neither of both is there for a while, or none at an end. */
const NOTHING = 40;

/**
 * Finds out where each of several sounds begins and ends that follow each
 * other: right after the one before, or where so much was lost in between, or
 * at any later time.
 */
export function divide(
  sounds: readonly Traced[],
  /** Steps at which a change is no surprise. */
  breaks: ReadonlySet<number> = new Set(),
): Span[] {
  const ways = sounds.reduce<Way[]>(
    (all, sound, index) => [...all, wayOf(sound, breaks, all[index - 1])],
    [],
  );
  const spans: Span[] = [];
  /** Where the one that comes next leaves off. */
  let end: number | undefined;
  for (const { sound, totals, starts, ends } of ways.toReversed()) {
    const { first, proof } = sound;
    end ??= lastOf(totals);
    const start = starts[end];
    spans.unshift({
      start: first + start,
      end: first + end,
      proof: proof[end] - proof[start],
    });
    end = ends[start];
  }
  return spans;
}

/** The best way to get to each step at which a sound may end. */
type Way = {
  sound: Traced;
  /** What speaks for it and for all before it. */
  totals: Float64Array;
  /** Where it begins, if it ends at a step. */
  starts: Int32Array;
  /** Where the one before has ended, if it begins at a step. */
  ends: Int32Array;
};

function wayOf(sound: Traced, breaks: ReadonlySet<number>, before?: Way): Way {
  const { first, proof } = sound;
  const totals = new Float64Array(proof.length);
  const starts = new Int32Array(proof.length);
  const ends = new Int32Array(proof.length);
  /** How much later this one could begin than the one before. */
  const later = before ? first - before.sound.first : 0;
  let start = 0;
  let best = -Infinity;
  /** Where the one before ends best, of all steps that were passed. */
  let ended = 0;
  let passed = 0;
  for (let step = 0; step < proof.length; step++) {
    let total = step ? -NOTHING : 0;
    if (before) {
      const now = step + later;
      for (; passed <= now && passed < before.totals.length; passed++)
        if (before.totals[passed] >= before.totals[ended]) ended = passed;
      const isSurprise = !breaks.has(first + step);
      total = before.totals[ended] - NOTHING;
      ends[step] = ended;
      for (const [end, costs] of [
        [now - before.sound.lost, CHANGE],
        [now, isSurprise ? CHANGE : 0],
      ]) {
        if (end > now || !(before.totals[end] - costs > total)) continue;
        total = before.totals[end] - costs;
        ends[step] = end;
      }
    }
    if (total - proof[step] > best) {
      best = total - proof[step];
      start = step;
    }
    totals[step] = best + proof[step];
    starts[step] = start;
  }
  return { sound, totals, starts, ends };
}

/** Where the last one ends: as late as possible, if little speaks against it. */
function lastOf(totals: Float64Array): number {
  const last = totals.length - 1;
  const best = totals.reduce(
    (most, total, step) => (total > totals[most] ? step : most),
    last,
  );
  return totals[best] - NOTHING > totals[last] ? best : last;
}
