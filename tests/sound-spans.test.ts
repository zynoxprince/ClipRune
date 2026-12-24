import { describe, expect, it } from "vitest";
import { divide, type Traced } from "../src/lib/sound-spans";

/** So much speaks for a sound at each step, from some step on. */
function traced(
  first: number,
  stretches: readonly (readonly [steps: number, each: number])[],
  lost = 0,
): Traced {
  const each = stretches.flatMap(([steps, value]) =>
    Array<number>(steps).fill(value),
  );
  const proof = new Float64Array(each.length + 1);
  for (const [index, value] of each.entries())
    proof[index + 1] = proof[index] + value;
  return { first, proof, lost };
}
const ranges = (...sounds: Traced[]) =>
  divide(sounds).map(({ start, end }) => [start, end]);

describe("where a sound begins and ends", () => {
  it("is where nothing speaks for it any more", () => {
    const [span] = divide([
      traced(0, [
        [100, -1],
        [200, 1],
        [80, -1],
      ]),
    ]);
    expect(span).toEqual({ start: 100, end: 300, proof: 200 });
  });
  it("is the end of everything, if little speaks against that", () => {
    const quiet = traced(7, [
      [30, -1],
      [200, 1],
      [39, -1],
    ]);
    expect(ranges(quiet)).toEqual([[7, 276]]);
    // Silence says nothing at all.
    const silent = traced(0, [
      [500, 0],
      [60, 1],
      [500, 0],
    ]);
    expect(ranges(silent)).toEqual([[0, 1060]]);
  });
  it("is not where something else is heard for a moment", () => {
    const noisy = traced(0, [
      [100, 1],
      [30, -3],
      [100, 1],
    ]);
    expect(ranges(noisy)).toEqual([[0, 230]]);
  });
});

describe("where one sound goes over into another one", () => {
  const first = (lost = 0) =>
    traced(
      0,
      [
        [100, 1],
        [200, -1],
      ],
      lost,
    );
  it("is right after the first one", () => {
    const second = traced(0, [
      [100, -1],
      [200, 1],
    ]);
    expect(ranges(first(), second)).toEqual([
      [0, 100],
      [100, 300],
    ]);
  });
  it("is never before the first one is over", () => {
    // The recorder went on while the camera was off, so nothing was lost.
    const long = [
      [130, 1],
      [170, -1],
    ] as const;
    const second = traced(0, [
      [100, -1],
      [200, 1],
    ]);
    const [[, ended], [began]] = ranges(traced(0, long, -30), second);
    expect(began).toBe(ended);
  });
  it("is later by what was lost in between", () => {
    const second = traced(20, [
      [125, -1],
      [155, 1],
    ]);
    // The recorder was off for 45 steps.
    expect(ranges(first(45), second)).toEqual([
      [0, 100],
      [145, 300],
    ]);
    // Without knowing that, it takes more to believe that nothing is there.
    expect(ranges(first(), second)).toEqual([
      [0, 100],
      [145, 300],
    ]);
    const nearly = traced(20, [
      [93, -1],
      [187, 1],
    ]);
    expect(ranges(first(13), nearly)).toEqual([
      [0, 100],
      [113, 300],
    ]);
    expect(ranges(first(), nearly)).toEqual([
      [0, 100],
      [100, 300],
    ]);
  });
  it("is at a break rather than anywhere else", () => {
    const vague = [
      traced(0, [
        [100, 1],
        [20, 0],
        [100, -1],
      ]),
      traced(0, [
        [100, -1],
        [20, 0],
        [100, 1],
      ]),
    ];
    const spans = divide(vague, new Set([112]));
    expect(spans.map(({ start, end }) => [start, end])).toEqual([
      [0, 112],
      [112, 220],
    ]);
    // Not if that is clearly wrong.
    const other = divide(vague, new Set([150]));
    expect(other[0].end).toBeLessThanOrEqual(120);
    expect(other[0].end).toBeGreaterThanOrEqual(100);
  });
  it("works for any number of them", () => {
    const steps = (at: number) =>
      traced(0, [
        [at * 100, -1],
        [100, 1],
        [(9 - at) * 100, -1],
      ]);
    const all = Array.from({ length: 10 }, (_, index) => steps(index));
    expect(ranges(...all)).toEqual(
      all.map((_, index) => [index * 100, (index + 1) * 100]),
    );
    expect(divide([])).toEqual([]);
  });
});
