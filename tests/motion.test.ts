import { describe, expect, it } from "vitest";
import { motionZoom, shotStarts } from "../src/lib/motion";
import type { Cue } from "../src/lib/types";

const cue = (start: number, end: number, text: string): Cue => ({
  id: String(start),
  start,
  end,
  text,
});
const cues = [
  cue(0, 4, "This is the opening line."),
  cue(4, 7, "A second thought begins"),
  cue(7, 9, "and carries on here."),
  cue(9, 9.8, "Short one."),
  cue(9.8, 14, "Then a longer closing line."),
];
const clip = { start: 0, end: 14 };

describe("punch-in shots", () => {
  it("changes shot at sentences, never in the middle of one or too quickly", () => {
    // 7 continues a sentence, and 9.8 follows the previous change by 0.8 s.
    expect(shotStarts(cues, clip)).toEqual([0, 4, 9]);
  });
  it("uses caption starts, spaced out, when there is no punctuation", () => {
    const plain = [0, 2, 4, 6, 8].map((start) =>
      cue(start, start + 2, "words"),
    );
    expect(shotStarts(plain, { start: 0, end: 10 })).toEqual([0, 4, 8]);
  });
  it("changes shot after a cut to hide the jump", () => {
    const starts = shotStarts(cues, {
      ...clip,
      cuts: [{ start: 1.9, end: 2.6, kind: "pause" }],
    });
    expect(starts).toContain(2.6);
  });
  it("alternates between two zoom levels and holds each one", () => {
    const at = (time: number) =>
      motionZoom({ motion: "punch", cues, duration: 14 }, time, clip);
    expect(at(0)).toBe(1);
    expect(at(3.9)).toBe(1);
    expect(at(4)).toBeGreaterThan(1.1);
    expect(at(8.9)).toBe(at(4));
    expect(at(9)).toBe(1);
  });
});

describe("slow push", () => {
  const push = (time: number, range: Parameters<typeof motionZoom>[2] = clip) =>
    motionZoom({ motion: "push", cues, duration: 14 }, time, range);
  it("moves steadily from the first frame to the last and stops there", () => {
    expect(push(0)).toBe(1);
    expect(push(7)).toBeCloseTo((push(0) + push(14)) / 2, 6);
    expect(push(20)).toBe(push(14));
    expect(push(-1)).toBe(1);
  });
  it("does not jump where footage was cut out", () => {
    const cut = {
      ...clip,
      cuts: [{ start: 5, end: 9, kind: "manual" as const }],
    };
    expect(push(5, cut)).toBeCloseTo(push(9, cut), 6);
  });
  it("stays still by default", () => {
    expect(motionZoom({ cues, duration: 14 }, 6, clip)).toBe(1);
  });
});
