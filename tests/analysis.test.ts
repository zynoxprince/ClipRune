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
describe("AI analysis validation", () => {
  it("accepts strict JSON and fenced JSON", () => {
    const json = JSON.stringify({ clips: [clip] });
    expect(parseAnalysis(json, 60, 15, 30)).toHaveLength(1);
    expect(
      parseAnalysis("```json\n" + json + "\n```", 60, 15, 30),
    ).toHaveLength(1);
  });
  it("filters invalid ranges and duplicate suggestions", () => {
    const clips = [
      clip,
      { ...clip },
      { ...clip, start: 40, end: 90 },
      { ...clip, start: 10, end: 11 },
    ];
    expect(parseAnalysis(JSON.stringify({ clips }), 60, 15, 30)).toEqual([
      clip,
    ]);
  });
  it("rejects fabricated fields and unusable clip results", () => {
    expect(() =>
      parseAnalysis('{"clips":[{"title":"hi"}]}', 60, 10, 30),
    ).toThrow();
    expect(() =>
      parseAnalysis(
        JSON.stringify({ clips: [{ ...clip, end: 500 }] }),
        60,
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
  });
});
