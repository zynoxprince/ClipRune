import { describe, expect, it } from "vitest";
import { changeAt } from "@/lib/transitions";
import type { Clip, Transition } from "@/lib/types";

const reel: Pick<Clip, "start" | "end" | "cuts"> = {
  start: 10,
  end: 60,
  cuts: [
    { start: 15, end: 15.5, kind: "pause" },
    { start: 20, end: 40, kind: "manual" },
    { start: 40.4, end: 50, kind: "manual" },
  ],
};
const still = { zoom: 1, shift: 0 };
const all: Transition[] = ["flash", "fade", "zoom", "slide"];

describe("changes between moments", () => {
  it.each(all)("%s leaves everything else alone", (transition) => {
    for (const time of [0, 10, 14.99, 15.5, 18, 41.5, 45, 55, 59.99, 60, 70])
      expect(changeAt(transition, reel, time)).toEqual(still);
    // A single moment has nothing to change to.
    expect(changeAt(transition, { start: 0, end: 5 }, 0)).toEqual(still);
  });

  it("does nothing unless it is asked to", () => {
    expect(changeAt(undefined, reel, 19.99)).toEqual(still);
    expect(changeAt("none", reel, 40)).toEqual(still);
  });

  it("is strongest right at the jump", () => {
    const veil = (transition: Transition, time: number) =>
      changeAt(transition, reel, time).veil?.opacity ?? 0;
    expect(veil("fade", 19.999)).toBeCloseTo(1, 2);
    expect(veil("fade", 40)).toBeCloseTo(1, 2);
    expect(veil("flash", 40)).toBeCloseTo(0.95, 2);
    expect(changeAt("zoom", reel, 40).zoom).toBeCloseTo(1.4, 2);
    expect(changeAt("slide", reel, 19.999).shift).toBeCloseTo(-1, 1);
    expect(changeAt("slide", reel, 40).shift).toBeCloseTo(1, 1);
    // It never goes back and forth.
    for (const transition of all) {
      const strength = (time: number) => {
        const { zoom, shift, veil } = changeAt(transition, reel, time);
        return zoom - 1 + Math.abs(shift) + (veil?.opacity ?? 0);
      };
      const before = [19.7, 19.8, 19.9, 19.95, 19.99].map(strength);
      expect(before).toEqual([...before].sort((a, b) => a - b));
      const after = [50, 50.05, 50.1, 50.2, 50.3, 50.4].map(strength);
      expect(after).toEqual([...after].sort((a, b) => b - a));
      expect(after.at(-1)).toBe(0);
    }
  });

  it("takes as long as ever in a faster or slower clip", () => {
    const at = (speed: number, before: number, after: number) => {
      const clip = { ...reel, speed };
      return [
        changeAt("fade", clip, 20 - before * speed).veil?.opacity,
        changeAt("fade", clip, 50 + after * speed).veil?.opacity,
      ];
    };
    for (const speed of [0.5, 1.25, 2])
      for (const [index, opacity] of at(speed, 0.1, 0.1).entries())
        expect(opacity).toBeCloseTo(at(1, 0.1, 0.1)[index]!, 6);
  });

  it("leaves something to see of a very short moment", () => {
    // The moment from 40 to 40.4 has a change on both of its sides.
    expect(changeAt("fade", reel, 40.2).veil?.opacity ?? 0).toBeCloseTo(0, 5);
  });
});
