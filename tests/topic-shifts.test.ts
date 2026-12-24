import { describe, expect, it } from "vitest";
import { topicShifts, type Passage } from "@/lib/topic-shifts";

/** One passage for every ten seconds, with some words each. */
const passages = (...said: string[]): Passage[] =>
  said.map((words, index) => ({
    start: index * 10,
    words: words ? words.split(" ") : [],
    opens: 0,
  }));
const topics = passages(
  ...["bread flour", "bread oven", "flour oven", "oven bread", "flour bread"],
  ...["bike chain", "chain wheel", "bike wheel", "wheel chain", "bike chain"],
  ...["rent flat", "flat rent", "rent city", "city flat", "rent flat"],
);
const lengths = (begins: number[], end: number) =>
  begins.map((first, index) => (begins[index + 1] ?? end) - first);

describe("where a talk turns to something else", () => {
  it("is where people stop using the same words", () => {
    expect(topicShifts(topics, 150, 50)).toEqual([0, 5, 10]);
  });

  it("is nowhere if they use the same words all along", () => {
    const same = passages(..."abcdefghij".split("").map(() => "bread flour"));
    expect(topicShifts(same, 100, 80)).toEqual([0]);
  });

  it("is told by words that say a lot, not by those that are always said", () => {
    const everywhere = topics.map((passage) => ({
      ...passage,
      words: [...passage.words, "people", "time"],
    }));
    expect(topicShifts(everywhere, 150, 50)).toEqual([0, 5, 10]);
  });

  it("is where something sounds like a beginning if the words do not tell", () => {
    const between = passages(
      ...["bread flour", "flour bread", "bread flour", "bread flour"],
      ...["", "", ""],
      ...["bike chain", "chain bike", "bike chain", "bike chain"],
    );
    const opening = (at: number) =>
      topicShifts(
        between.map((passage, index) => ({
          ...passage,
          opens: index === at ? 2 : 0,
        })),
        110,
        50,
      );
    expect(opening(4)).toEqual([0, 4]);
    expect(opening(5)).toEqual([0, 5]);
    expect(opening(6)).toEqual([0, 6]);
  });

  it("is not in the middle of a sentence", () => {
    const begins = topicShifts(
      topics.map((passage, index) => ({
        ...passage,
        opens: index === 5 ? -3 : 0,
      })),
      150,
      50,
    );
    expect(begins).not.toContain(5);
  });

  it("begins with what is said first, however that sounds", () => {
    const [first, ...others] = topics;
    expect(topicShifts([{ ...first, opens: -50 }, ...others], 150, 50)).toEqual(
      [0, 5, 10],
    );
  });

  it("leaves no section that is too short to look for", () => {
    const quick = topics.map((passage, index) => ({
      ...passage,
      start: index * 3,
      opens: 8,
    }));
    const sections = topicShifts(quick, 45, 5).map(
      (first) => quick[first].start,
    );
    expect(sections.length).toBeGreaterThan(2);
    for (const length of lengths(sections, 45))
      expect(length).toBeGreaterThanOrEqual(10);
  });

  it("comes about as often as usual where the words tell nothing", () => {
    const silent = passages(...Array<string>(120).fill(""));
    const sections = topicShifts(silent, 1200, 200).map((first) => first * 10);
    for (const length of lengths(sections, 1200)) {
      expect(length).toBeGreaterThan(100);
      expect(length).toBeLessThan(400);
    }
  });

  it("is somewhere even in a very long talk about one thing", () => {
    const long = passages(...Array<string>(200).fill("bread"));
    const sections = topicShifts(long, 2000, 60).map((first) => first * 10);
    for (const length of lengths(sections, 2000))
      expect(length).toBeLessThanOrEqual(300);
  });

  it("knows only one section where little is said, and none for silence", () => {
    expect(topicShifts([], 60, 60)).toEqual([]);
    expect(topicShifts(passages("bread"), 60, 60)).toEqual([0]);
    expect(topicShifts(passages(""), 60, 60)).toEqual([0]);
  });
});
