import { describe, it, expect } from "vitest";
import { analysisSchema, parseAnalysis } from "../src/lib/analysis";
const clip = {
  title: "A useful idea",
  start: 5,
  end: 25,
  score: 85,
  reason: "Complete thought",
  hook: "Try this",
};
const source = { duration: 60 };
describe("AI analysis validation", () => {
  it("accepts strict JSON and fenced JSON", () => {
    const json = JSON.stringify({ clips: [clip] });
    expect(parseAnalysis(json, source, 15, 30)).toHaveLength(1);
    expect(
      parseAnalysis("```json\n" + json + "\n```", source, 15, 30),
    ).toHaveLength(1);
  });
  it("filters invalid ranges and duplicate suggestions", () => {
    const clips = [
      clip,
      { ...clip },
      { ...clip, start: 40, end: 90 },
      { ...clip, start: 10, end: 11 },
    ];
    expect(parseAnalysis(JSON.stringify({ clips }), source, 15, 30)).toEqual([
      clip,
    ]);
  });
  it("keeps every clip within one of several recordings", () => {
    const parts = [{ start: 0 }, { start: 22 }, { start: 50 }];
    const clips = [
      // Most of it is in the first one, then most of it in the second one.
      { ...clip, start: 2, end: 23 },
      { ...clip, start: 21, end: 45 },
      // What is left in one of them is too short.
      { ...clip, start: 38, end: 56 },
      { ...clip, start: 30, end: 50 },
    ];
    const found = parseAnalysis(
      JSON.stringify({ clips }),
      { parts, duration: 60 },
      15,
      30,
    );
    expect(found.map(({ start, end }) => [start, end])).toEqual([
      [2, 21.999],
      [22, 45],
      [30, 49.999],
    ]);
  });
  it("rejects fabricated fields and unusable clip results", () => {
    expect(() =>
      parseAnalysis('{"clips":[{"title":"hi"}]}', source, 10, 30),
    ).toThrow();
    expect(() =>
      parseAnalysis(
        JSON.stringify({ clips: [{ ...clip, end: 500 }] }),
        source,
        10,
        30,
      ),
    ).toThrow();
  });
  it("validates all transcript timestamps and requested ranges", () => {
    const valid = {
      model: "openai/gpt-4o-mini",
      duration: 60,
      minDuration: 15,
      maxDuration: 30,
      count: 5,
      focus: "",
      cues: [{ start: 0, end: 20, text: "hello" }],
    };
    expect(analysisSchema.safeParse(valid).success).toBe(true);
    expect(
      analysisSchema.safeParse({ ...valid, minDuration: 50 }).success,
    ).toBe(false);
    expect(
      analysisSchema.safeParse({
        ...valid,
        cues: [{ start: 20, end: 10, text: "bad" }],
      }).success,
    ).toBe(false);
    expect(
      analysisSchema.safeParse({ ...valid, model: "../../?x=foo" }).success,
    ).toBe(false);
    const starts = (...moments: number[]) => ({
      ...valid,
      parts: moments.map((start) => ({ start, name: "Private.mp4" })),
    });
    // What a file is called is nobody's business.
    expect(analysisSchema.parse(starts(0, 20)).parts).toEqual([
      { start: 0 },
      { start: 20 },
    ]);
    expect(analysisSchema.safeParse(starts(-1)).success).toBe(false);
    expect(
      analysisSchema.safeParse(starts(...Array(101).fill(1))).success,
    ).toBe(false);
  });
});
