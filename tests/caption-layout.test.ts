import { describe, it, expect } from "vitest";
import { wrapCaption, wrapEvenly } from "../src/lib/caption-layout";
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
  it("leaves no word alone on the last line", () => {
    const text =
      "No exactamente. Ahorré un año antes de decírselo a nadie de allí.";
    const linesOf = (wrap: typeof wrapCaption, text: string, width: number) =>
      wrap(text, width, measure).map((line) => line.text);
    expect(linesOf(wrapCaption, text, 600)).toEqual([
      "No exactamente. Ahorré un año antes de decírselo a nadie de",
      "allí.",
    ]);
    const even = wrapEvenly(text, 600, measure);
    expect(even.map((line) => line.text)).toEqual([
      "No exactamente. Ahorré un año antes",
      "de decírselo a nadie de allí.",
    ]);
    expect(even[1].words[0]).toEqual({ text: "de", index: 6 });
    // Nothing to do where one line is enough, or none.
    expect(linesOf(wrapEvenly, text, 700)).toEqual([text]);
    expect(linesOf(wrapEvenly, " ", 700)).toEqual([]);
    // No word is broken for it, but what has no spaces is broken anywhere.
    expect(linesOf(wrapEvenly, "unbelievable at", 130)).toEqual([
      ...["unbelievable", "at"],
    ]);
    expect(linesOf(wrapEvenly, "这是一个没有空格的字幕", 100)).toEqual([
      ...["这是一个没有", "空格的字幕"],
    ]);
  });
  it("has as few lines as ever, and none that is wider than it has to be", () => {
    let seed = 7;
    const random = (below: number) =>
      (seed = (seed * 48_271) % 2_147_483_647) % below;
    for (let round = 0; round < 300; round++) {
      const words = Array.from({ length: 1 + random(16) }, () =>
        "x".repeat(1 + random(9)),
      );
      const text = words.join(" ");
      const width = 90 + random(300);
      const widest = (lines: { text: string }[]) =>
        Math.max(...lines.map((line) => measure(line.text)));
      const lines = wrapEvenly(text, width, measure);
      const usual = wrapCaption(text, width, measure);
      expect(lines).toHaveLength(usual.length);
      expect(lines.flatMap((line) => line.words)).toEqual(
        usual.flatMap((line) => line.words),
      );
      expect(widest(lines)).toBeLessThanOrEqual(widest(usual));
      const longest = Math.max(...words.map(measure));
      if (lines.length === 1 || widest(lines) === longest) continue;
      const narrower = wrapCaption(text, widest(lines) - 5, measure);
      expect(narrower.length).toBeGreaterThan(lines.length);
    }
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
