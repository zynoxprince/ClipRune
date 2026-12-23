import { describe, expect, it } from "vitest";
import { bestPath } from "../src/lib/best-path";

/** What every way through a few moments is worth, to compare with. */
function everyPath(
  choices: number,
  moments: number,
  worth: (path: readonly number[]) => number,
) {
  let paths: number[][] = [[]];
  for (let moment = 0; moment < moments; moment++)
    paths = paths.flatMap((path) =>
      Array.from({ length: choices }, (_, choice) => [...path, choice]),
    );
  return Math.max(...paths.map(worth));
}
/** Numbers that look random, and are the same every time. */
function numbers(seed: number) {
  let state = seed;
  return () => (state = (state * 16_807) % 2_147_483_647) / 2_147_483_647;
}
/** What a way is worth, by the same rules. */
const worthOf =
  (
    gain: (moment: number, choice: number) => number,
    cost: (moment: number, choice: number) => number,
    haste: readonly number[] = [],
  ) =>
  (path: readonly number[]) => {
    let total = 0;
    let began = 0;
    for (const [moment, choice] of path.entries()) {
      if (!moment || path[moment - 1] !== choice) {
        if (moment) total -= haste[moment - began - 1] ?? 0;
        total -= cost(moment, choice);
        began = moment;
      }
      total += gain(moment, choice);
    }
    return total - (haste[path.length - began - 1] ?? 0);
  };

describe("the best way through many moments", () => {
  it("changes as soon as it is worth what it costs", () => {
    const gains = [
      [1, 1, 1, 0, 0, 0, 0, 0],
      [0, 0, 0, 1, 1, 1, 0, 0],
    ];
    const path = (price: number) =>
      bestPath(
        2,
        8,
        (moment, choice) => gains[choice][moment],
        () => price,
      ).join("");
    expect(path(2)).toBe("00011111");
    expect(path(3.5)).toBe("00000000");
  });

  it("has no answer without anything to choose", () => {
    const nothing = () => 0;
    expect(bestPath(0, 3, nothing, nothing)).toEqual([]);
    expect(bestPath(3, 0, nothing, nothing)).toEqual([]);
    expect(bestPath(2, 3, nothing, nothing)).toEqual([0, 0, 0]);
  });

  it("does not leave a choice right after it was made", () => {
    // The second one is worth a little more, but only for two moments.
    const gain = (moment: number, choice: number) =>
      choice === 1 ? (moment === 4 || moment === 5 ? 3 : -3) : 0;
    const path = (haste?: number[]) =>
      bestPath(2, 10, gain, () => 1, haste).join("");
    expect(path()).toBe("0000110000");
    expect(path([6, 4, 2])).toBe("0000000000");
    // One that has begun long ago can end like before.
    expect(path([6, 0, 0])).toBe("0000110000");
  });

  it("does not end with something hasty either", () => {
    const gain = (moment: number, choice: number) =>
      choice === (moment < 7 ? 0 : 1) ? 1 : 0;
    const path = (haste: number[]) =>
      bestPath(2, 8, gain, () => 0.5, haste).join("");
    expect(path([])).toBe("00000001");
    expect(path([1])).toBe("00000000");
  });

  it("is as good as the best of all ways there are", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = numbers(seed);
      const table = Array.from({ length: 7 }, () => [next(), next(), next()]);
      const gain = (moment: number, choice: number) => table[moment][choice];
      const price = next();
      const cost = (moment: number, choice: number) =>
        price * (1 + 0.1 * choice + 0.01 * moment);
      for (const haste of [
        [],
        [next()],
        [1.5, 1, 0.5].map((x) => x * next()),
      ]) {
        const worth = worthOf(gain, cost, haste);
        const path = bestPath(3, 7, gain, cost, haste);
        expect(path).toHaveLength(7);
        expect(worth(path)).toBeCloseTo(everyPath(3, 7, worth), 9);
      }
    }
  });
});
