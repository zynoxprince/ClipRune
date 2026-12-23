import { describe, expect, it } from "vitest";
import { assign } from "@/lib/assign";
import { dice } from "./helpers/voices";

/** The least that any choice of columns costs, by trying all of them. */
function cheapest(costs: number[][], row = 0, taken = new Set<number>()) {
  if (row === costs.length) return 0;
  let least = Infinity;
  costs[row].forEach((cost, column) => {
    if (taken.has(column)) return;
    taken.add(column);
    least = Math.min(least, cost + cheapest(costs, row + 1, taken));
    taken.delete(column);
  });
  return least;
}

describe("columns for rows", () => {
  it("gives up the best place of one row if that is better for all", () => {
    expect(
      assign([
        [3, 5],
        [2.5, 9],
      ]),
    ).toEqual([1, 0]);
  });

  it("is as cheap as the best of all choices, and uses no column twice", () => {
    const random = dice(3);
    for (let round = 0; round < 400; round++) {
      const rows = 1 + Math.floor(random() * 5);
      const columns = rows + Math.floor(random() * 3);
      const costs = Array.from({ length: rows }, () =>
        // Many costs are the same, as they are for people nobody has heard yet.
        Array.from({ length: columns }, () =>
          random() < 0.3 ? 0 : Math.round((random() - 0.7) * 100) / 10,
        ),
      );
      const found = assign(costs);
      expect(new Set(found).size).toBe(rows);
      expect(
        found.reduce((sum, column, row) => sum + costs[row][column], 0),
      ).toBeCloseTo(cheapest(costs), 9);
    }
  });

  it("has nothing to do without rows", () => {
    expect(assign([])).toEqual([]);
  });
});
