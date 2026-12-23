/**
 * The best choice for each of many moments in a row: what a choice gains there,
 * without what it costs to change to it.
 */
export function bestPath(
  choices: number,
  moments: number,
  gain: (moment: number, choice: number) => number,
  /** What it costs to begin with a choice at some moment. */
  cost: (moment: number, choice: number) => number,
  /** What it costs to end one again after a single moment, after two, … */
  haste: readonly number[] = [],
): number[] {
  if (!choices || !moments) return [];
  const all = Array.from({ length: choices }, (_, choice) => choice);
  /** A choice that has been made this many moments ago can end at any time. */
  const settled = haste.length;
  /** The best totals of all choices, by how long ago they have been made. */
  let totals = Array.from({ length: settled + 1 }, () =>
    new Float64Array(choices).fill(-Infinity),
  );
  for (const choice of all)
    totals[0][choice] = gain(0, choice) - cost(0, choice);
  const more = new Float64Array(choices);
  const steps: { ended: State; stayed: Uint8Array }[] = [];
  for (let moment = 1; moment < moments; moment++) {
    const ended = bestEnd(totals, haste);
    const stayed = new Uint8Array(choices);
    // All of them are a moment older now.
    totals = [totals[settled], ...totals.slice(0, settled)];
    for (const choice of all) {
      const before = totals[0][choice];
      const begins = ended.total - cost(moment, choice);
      const next = settled ? totals[settled][choice] : begins;
      if (before >= next) stayed[choice] = 1;
      totals[0][choice] = begins;
      totals[settled][choice] = Math.max(before, next);
      more[choice] = gain(moment, choice);
    }
    for (const total of totals)
      for (let choice = 0; choice < choices; choice++)
        total[choice] += more[choice];
    steps.push({ ended, stayed });
  }
  let { choice, age } = bestEnd(totals, haste);
  const path = [choice];
  for (const { ended, stayed } of steps.reverse()) {
    if (age < settled || !stayed[choice]) {
      if (age) age--;
      else ({ choice, age } = ended);
    }
    path.push(choice);
  }
  return path.reverse();
}

type State = { choice: number; age: number; total: number };
/** The best one to end with, or to change from. */
function bestEnd(
  totals: readonly Float64Array[],
  haste: readonly number[],
): State {
  let best: State = { choice: 0, age: 0, total: -Infinity };
  for (const [age, all] of totals.entries()) {
    const price = haste[age] ?? 0;
    for (let choice = 0; choice < all.length; choice++) {
      const total = all[choice] - price;
      if (total > best.total) best = { choice, age, total };
    }
  }
  return best;
}
