import { describe, expect, it } from "vitest";
import { isSilent, saidIn, shared, wordedParts } from "../src/lib/said";

const word = (text: string, start: number) => ({
  text,
  start,
  end: start + 0.4,
});
const cue = (text: string, start: number, end: number) => ({
  id: text,
  text,
  start,
  end,
});
/** Three videos of ten seconds each. */
const parts = [0, 10, 20].map((start) => ({ name: `${start}.mp4`, start }));

describe("what is known about the words of a source", () => {
  it("is all or nothing for a single video", () => {
    expect(wordedParts({})).toEqual([
      { start: 0, end: Infinity, hasWords: false },
    ]);
    expect(wordedParts({ words: [word("Hi", 900)] })).toEqual([
      { start: 0, end: Infinity, hasWords: true },
    ]);
  });

  it("is something else for each of several videos", () => {
    const known = (...starts: number[]) =>
      wordedParts({
        parts,
        words: starts.map((start) => word("Hi", start)),
      }).map(({ hasWords }) => hasWords);
    expect(known()).toEqual([false, false, false]);
    expect(known(3, 5)).toEqual([true, false, false]);
    expect(known(3, 20)).toEqual([true, false, true]);
    expect(known(10)).toEqual([false, true, false]);
    // Words that somebody else has put into another order.
    expect(known(25, 3)).toEqual([true, false, true]);
  });

  it("is nothing where a voice came later than the words", () => {
    const known = (
      unwritten: { start: number; end: number }[],
      words = [word("Hi", 5)],
    ) =>
      wordedParts({ words, unwritten }).map(({ start, end, hasWords }) => [
        ...[start, end, hasWords],
      ]);
    expect(known([{ start: 2, end: 8 }])).toEqual([
      [0, 2, true],
      [2, 8, false],
      // Nobody says a word there, and that is known.
      [8, Infinity, true],
    ]);
    expect(
      known([
        { start: 0, end: 1 },
        { start: 1, end: 3 },
        { start: 4, end: Infinity },
      ]),
    ).toEqual([
      [0, 1, false],
      [1, 3, false],
      [3, 4, true],
      [4, Infinity, false],
    ]);
    // Without any words, there is nothing to tell apart.
    expect(known([{ start: 2, end: 8 }], [])).toEqual([[0, Infinity, false]]);
    // It can go on from one video into the next one.
    expect(
      wordedParts({
        parts,
        words: [word("Hi", 1), word("Ho", 11)],
        unwritten: [{ start: 8, end: 12 }],
      }).map(({ start, end, hasWords }) => [start, end, hasWords]),
    ).toEqual([
      [0, 8, true],
      [8, 9.999, false],
      [10, 12, false],
      [12, 19.999, true],
      [20, Infinity, false],
    ]);
    // One of them can be in another video than the first one.
    expect(
      wordedParts({
        parts,
        words: [word("Hi", 1), word("Ho", 11)],
        unwritten: [
          { start: 2, end: 3 },
          { start: 15, end: 16 },
        ],
      }).map(({ start, hasWords }) => [start, hasWords]),
    ).toEqual([
      ...[[0, true] as const, [2, false] as const, [3, true] as const],
      ...[[10, true] as const, [15, false] as const, [16, true] as const],
      [20, false],
    ]);
  });
});

describe("what is said in a range", () => {
  const project = {
    parts,
    words: [word("Hello", 1), word("there", 2), word("Bye", 25)],
    cues: [
      cue("Hello there", 1, 2.4),
      cue("A new one", 11, 13),
      cue("And more", 14, 16),
      cue("Bye", 25, 25.4),
    ],
  };
  const texts = (start: number, end: number) =>
    saidIn(project, { start, end }).map(({ said }) =>
      said.map(({ text }) => text),
    );

  it("comes word by word where that is known, and else by captions", () => {
    expect(texts(0, 30)).toEqual([
      ["Hello", "there"],
      ["A new one", "And more"],
      ["Bye"],
    ]);
  });

  it("keeps to the range, and to the videos in it", () => {
    expect(texts(1.8, 13.5)).toEqual([["there"], ["A new one"]]);
    expect(saidIn(project, { start: 13.2, end: 13.8 })).toEqual([
      { start: 13.2, end: 13.8, said: [] },
    ]);
    // Somebody was in the middle of a word when it began, and when it ended.
    expect(texts(1.2, 2.1)).toEqual([["Hello", "there"]]);
    // The edge of a video belongs to that one only.
    expect(texts(0, 9.999)).toHaveLength(1);
    expect(texts(10, 19.999)).toHaveLength(1);
  });
});

describe("what two ranges have in common", () => {
  const range = (start: number, end: number) => ({ start, end });
  it("is what lies in both of them", () => {
    expect(shared(range(1, 5), range(3, 8))).toEqual(range(3, 5));
    expect(shared(range(3, 8), range(1, 5))).toEqual(range(3, 5));
    expect(shared(range(1, 9), range(3, 5))).toEqual(range(3, 5));
  });
  it("is nothing where one ends and the other begins", () => {
    expect(shared(range(1, 3), range(3, 8))).toBeUndefined();
    expect(shared(range(1, 2), range(3, 8))).toBeUndefined();
  });
});

describe("a video without any sound", () => {
  const quiet = (...pairs: [number, number][]) => ({
    waveform: { peaks: [], duration: 30.02, quiet: pairs },
  });
  it("is quiet from its start to its end", () => {
    const range = { start: 10, end: 19.999 };
    expect(isSilent(quiet([10, 20]), range)).toBe(true);
    expect(isSilent(quiet([4, 25]), range)).toBe(true);
    // Codecs make a noise where they begin and where they end.
    expect(isSilent(quiet([10.1, 19.9]), range)).toBe(true);
    expect(isSilent(quiet([10.5, 20]), range)).toBe(false);
    expect(isSilent(quiet([10, 19]), range)).toBe(false);
    expect(isSilent(quiet([10, 14], [15, 20]), range)).toBe(false);
  });

  it("can be the last one, or one whose end nobody knows", () => {
    expect(isSilent(quiet([20, 30]), { start: 20, end: 30 })).toBe(true);
    expect(isSilent(quiet([20, 30]), { start: 20, end: Infinity })).toBe(true);
  });

  it("is not known as long as nobody has listened", () => {
    expect(isSilent({}, { start: 0, end: 30 })).toBe(false);
    expect(isSilent(quiet(), { start: 0, end: 30 })).toBe(false);
  });
});
