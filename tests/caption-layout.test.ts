import { describe, it, expect } from "vitest";
import { wrapCaption, wrapEvenly } from "../src/lib/caption-layout";
import { reflowCues } from "../src/lib/transcript";
describe("caption readability", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  const linesOf = (wrap: typeof wrapCaption, text: string, width: number) =>
    wrap(text, width, measure).map((line) => line.text);
  const rowsOf = (text: string, width: number) =>
    linesOf(wrapEvenly, text, width);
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
    expect(rowsOf(text, 700)).toEqual([text]);
    expect(rowsOf(" ", 700)).toEqual([]);
    // No word is broken for it, but what has no spaces is broken between them.
    expect(rowsOf("unbelievable at", 130)).toEqual(["unbelievable", "at"]);
    expect(rowsOf("这是一个没有空格的字幕", 100)).toEqual([
      ...["这是一个没有", "空格的字幕"],
    ]);
  });
  it("also has even lines before a word that is wider than these", () => {
    const text = "So this is what people say now: antidisestablishmentarianism";
    expect(linesOf(wrapCaption, text, 280)).toEqual([
      ...["So this is what people say", "now:", "antidisestablishmentarianism"],
    ]);
    expect(rowsOf(text, 280)).toEqual([
      ...["So this is what", "people say now:", "antidisestablishmentarianism"],
    ]);
  });
  it("ends a row between words, also where no spaces are between them", () => {
    const bakery = "新しいパン屋を開くまでの3年間";
    expect(linesOf(wrapCaption, bakery, 130)).toEqual([
      ...["新しいパン屋を開くまでの", "3年間"],
    ]);
    expect(rowsOf(bakery, 130)).toEqual(["新しいパン屋を", "開くまでの3年間"]);
    // No sign and no particle is the first of a row.
    expect(rowsOf("错误，真的没有想到", 60)).toEqual([
      "错误，真的",
      "没有想到",
    ]);
    // Neither do these: "昨日" and "と" stay with what is around them.
    expect(rowsOf("昨日「すごい！」と言われた", 90)).toEqual([
      "昨日「すごい！」と",
      "言われた",
    ]);
  });
  it("divides words only where one of them needs more than a row", () => {
    expect(rowsOf("Yes, unbelievable", 120)).toEqual(["Yes,", "unbelievable"]);
    // Between the words of a phrase first, and anywhere at last.
    expect(rowsOf("これはとてもおいしい", 70)).toEqual([
      ...["これはとても", "おいしい"],
    ]);
    const long = "Donaudampfschifffahrtsgesellschaft";
    expect(rowsOf(long, 120).join("")).toBe(long);
    expect(rowsOf(long, 120).map((text) => text.length)).toEqual([12, 12, 10]);
  });
  it("divides an address at its slashes, and long words at a hyphen", () => {
    expect(rowsOf("https://example.com/recipes/bread", 220)).toEqual([
      "https://example.com/",
      "recipes/bread",
    ]);
    expect(rowsOf("a state-of-the-art-kitchen", 160)).toEqual([
      ...["a", "state-of-the-", "art-kitchen"],
    ]);
    // Two of these signs belong together.
    expect(rowsOf("understand--really", 140)).toEqual([
      ...["understand--", "really"],
    ]);
  });
  it("goes on behind a word that needed several rows", () => {
    const lines = wrapCaption("so これは私の人生で一番大きな yes", 90, measure);
    expect(lines.map((line) => line.text)).toEqual([
      ...["so", "これは私の人生で", "一番大きな yes"],
    ]);
    expect(lines.map(({ words }) => words)).toEqual([
      [{ text: "so", index: 0 }],
      [{ text: "これは私の人生で", index: 1 }],
      [
        { text: "一番大きな", index: 1 },
        { text: "yes", index: 2 },
      ],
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
