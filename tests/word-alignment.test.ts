import { describe, expect, it } from "vitest";
import { createTokenReader } from "@/lib/speech-tokens";
import { alignLabels, createLabelReader } from "@/lib/word-alignment";
import { timeWords } from "@/lib/word-spans";

const BLANK = 3;
/** Scores of a sound in which these labels are heard, moment after moment. */
const heard = (labels: number[], classes = 4) => ({
  data: Float32Array.from(
    labels.flatMap((label) =>
      Array.from({ length: classes }, (_, at) => (at === label ? -0.1 : -5)),
    ),
  ),
  ...{ frames: labels.length, classes, blank: BLANK },
});

describe("finding labels in a sound", () => {
  it("tells from when to when each of them is heard", () => {
    const sound = heard([3, 0, 0, 3, 3, 1, 2, 2, 2, 3]);
    expect(alignLabels(sound, [0, 1, 2])).toEqual([
      [1, 3],
      [5, 6],
      [6, 9],
    ]);
  });
  it("keeps the same label apart when it comes twice", () => {
    expect(alignLabels(heard([0, 0, 3, 0, 3]), [0, 0])).toEqual([
      [0, 2],
      [3, 4],
    ]);
    // Something has to be between them, even if nobody has noticed it.
    const [first, second] = alignLabels(heard([0, 0, 0, 0]), [0, 0])!;
    expect(first[1]).toBeLessThan(second[0]);
  });
  it("finds a place for what was hardly heard, in the right order", () => {
    const spans = alignLabels(heard([3, 0, 3, 3, 2, 3]), [0, 1, 2])!;
    expect(spans[0]).toEqual([1, 2]);
    expect(spans[2]).toEqual([4, 5]);
    expect(spans[1][0]).toBeGreaterThanOrEqual(2);
    expect(spans[1][1]).toBeLessThanOrEqual(4);
  });
  it("divides moments for somebody who talks very fast", () => {
    const spans = alignLabels(heard([0, 1, 2]), [0, 1, 2, 0, 1])!;
    expect(spans).toHaveLength(5);
    expect(spans[0][0]).toBe(0);
    for (const [index, [start, end]] of spans.entries()) {
      expect(end).toBeGreaterThan(start);
      if (index) expect(start).toBeGreaterThanOrEqual(spans[index - 1][1]);
    }
    expect(spans[4][1]).toBeLessThanOrEqual(3);
  });
  it("gives up when there is no time for all of them", () => {
    expect(alignLabels(heard([0, 1]), [0, 1, 2, 0, 1])).toBeUndefined();
    expect(alignLabels(heard([0, 1]), [])).toEqual([]);
  });
});

describe("the labels of a word", () => {
  const vocab = Object.fromEntries(
    ["▁", "s", "t", "r", "a", "e", "▁s", "tr", "ss", "2", ".", "5"].map(
      (label, id) => [label, id],
    ),
  );
  vocab["<0xC3>"] = 20;
  vocab["<0xA9>"] = 21;
  const merges = [["t", "r"], "▁ s", ["s", "s"]] as (
    string | [string, string]
  )[];
  const read = createLabelReader({ model: { vocab, merges } }, vocab["▁"]);
  const labels = (word: string) =>
    read(word).map((id) => Object.keys(vocab).find((key) => vocab[key] === id));

  it("are made of the pairs that come first", () => {
    expect(labels("Stras")).toEqual(["▁s", "tr", "a", "s"]);
    expect(labels("tsstr")).toEqual(["t", "ss", "tr"]);
  });
  it("leave out signs and capitals, but not the point in a number", () => {
    expect(labels("“Trä”")).toEqual(labels("trä"));
    expect(labels("2.5.")).toEqual(["2", ".", "5"]);
    expect(labels("Straße")).toEqual(labels("strasse"));
    expect(labels("–")).toEqual([]);
    expect(labels("٢٫٥")).toHaveLength(1);
  });
  it("are its bytes where a letter is missing", () => {
    expect(labels("é")).toEqual(["<0xC3>", "<0xA9>"]);
  });
});

describe("tokens", () => {
  const { idOf, textOf } = createTokenReader({
    model: {
      vocab: { "▁": 0, "▁Hel": 1, lo: 2, ",": 3, "▁caf": 4, "<|en|>": 9 },
    },
    added_tokens: [
      { id: 7, content: "<|endoftext|>" },
      { id: 9, content: "<|en|>" },
    ],
  });
  it("become what somebody has said", () => {
    expect(textOf([0, 1, 2, 3, 4, 9, 7])).toBe("Hello, caf");
    expect(textOf([])).toBe("");
  });
  it("can be bytes that are one letter together", () => {
    const { textOf } = createTokenReader({
      model: { vocab: { "▁caf": 1, "<0xC3>": 2, "<0xA9>": 3 } },
      added_tokens: [],
    });
    expect(textOf([1, 2, 3])).toBe("café");
  });
  it("have to be known", () => {
    expect(idOf("<|endoftext|>")).toBe(7);
    expect(idOf("▁")).toBe(0);
    expect(() => idOf("<|undefined|>")).toThrow("this language");
  });
});

describe("the times of words", () => {
  it("go from their first sound to their last one", () => {
    const words = ["«", "Hello", "–", "world!", "♪"];
    const spans: [number, number][] = [
      [0.1, 0.2],
      [0.2, 0.5],
      [0.8, 0.9],
      [0.9, 1.3],
    ];
    expect(timeWords(words, [0, 2, 0, 2, 0], spans, 1.2)).toEqual([
      { text: "« Hello –", start: 0.1, end: 0.5 },
      { text: "world! ♪", start: 0.8, end: 1.2 },
    ]);
  });
  it("are guessed when nobody knows them", () => {
    expect(timeWords(["a", "bcd"], [1, 1], undefined, 2)).toEqual([
      { text: "a", start: 0, end: 0.5 },
      { text: "bcd", start: 0.5, end: 2 },
    ]);
  });
  it("do not exist for signs alone", () => {
    expect(timeWords(["…"], [0], [], 2)).toEqual([]);
  });
});
