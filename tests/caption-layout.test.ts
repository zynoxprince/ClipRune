import { describe, it, expect } from "vitest";
import { wrapCaption } from "../src/lib/caption-layout";
import { reflowCues } from "../src/lib/transcript";
describe("caption readability", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  it("wraps words without exceeding the canvas width", () => {
    const lines = wrapCaption(
      "A useful idea deserves room to breathe",
      120,
      measure,
    );
    expect(lines.every((line) => measure(line.text) <= 120)).toBe(true);
    expect(
      lines
        .flatMap((line) => line.words)
        .map((w) => w.text)
        .join(" "),
    ).toBe("A useful idea deserves room to breathe");
  });
  it("wraps CJK text and long unbroken strings instead of drawing off screen", () => {
    const text = "这是一个没有空格的很长字幕文本";
    const lines = wrapCaption(text, 50, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map((l) => l.text).join("")).toBe(text);
    expect(lines.every((l) => measure(l.text) <= 50)).toBe(true);
    expect(lines.flatMap((l) => l.words).every((w) => w.index === 0)).toBe(
      true,
    );
  });
  it("reflows long captions while preserving text and exact source coverage", () => {
    const input = {
      id: "a",
      start: 2,
      end: 14,
      text: "one two three four five six seven eight nine ten eleven twelve",
    };
    const cues = reflowCues([input], 5);
    expect(cues).toHaveLength(3);
    expect(cues.map((c) => c.text).join(" ")).toBe(input.text);
    expect(cues[0].start).toBe(2);
    expect(cues.at(-1)?.end).toBe(14);
    expect(cues[1].start).toBe(cues[0].end);
  });
});
