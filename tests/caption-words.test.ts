import { describe, expect, it } from "vitest";
import { captionWords, spokenWords } from "@/lib/caption-words";
import { wordsOf } from "@/lib/sentences";
import { speechChunksToCues } from "@/lib/transcript";
import type { Cue, Word } from "@/lib/types";
import dialogue from "./fixtures/dialogue-words.json";

const SPOKEN =
  "so what I learned in the first year is that nobody cares about your idea until you show them something that works and that is a lot";
/** Somebody who talks with the same short break between all words. */
function fluently(gap: number): Word[] {
  let end = -gap;
  return SPOKEN.split(" ").map((text) => {
    const start = end + gap;
    end = start + 0.04 + text.length * 0.05;
    return { text, start, end };
  });
}
/** The captions that these words become. */
const captionsOf = (words: readonly Word[]) =>
  speechChunksToCues(
    words.map(({ text, start, end, speaker }) => ({
      text,
      speaker,
      timestamp: [start, end],
    })),
    100,
  );
const heardIn = (words: Word[], cue: Omit<Cue, "id">) =>
  spokenWords({ words }, cue, wordsOf(cue.text).length)
    ?.map(({ text }) => text)
    .join(" ");

describe("the words behind a caption", () => {
  it.each([0, 0.01, 0.05, 0.08, 0.2])(
    "are known in fluent speech with %f s between words",
    (gap) => {
      const words = fluently(gap);
      const cues = captionsOf(words);
      expect(cues.length).toBeGreaterThan(3);
      for (const cue of cues) expect(heardIn(words, cue)).toBe(cue.text);
    },
  );

  it("are known in a whole conversation", () => {
    const cues = captionsOf(dialogue);
    expect(cues).toHaveLength(28);
    for (const cue of cues) expect(heardIn(dialogue, cue)).toBe(cue.text);
  });

  it("are those of its own speaker when two people talk at once", () => {
    const words = [
      { text: "I", start: 1, end: 1.2, speaker: 0 },
      { text: "yes", start: 1.1, end: 1.3, speaker: 1 },
      { text: "really", start: 1.25, end: 1.8, speaker: 0 },
      { text: "like", start: 1.8, end: 2.1, speaker: 0 },
      { text: "true", start: 2, end: 2.4, speaker: 1 },
    ];
    const says = (text: string, start: number, end: number, speaker?: number) =>
      heardIn(words, { text, start, end, speaker });
    expect(says("I really like", 1, 2.1, 0)).toBe("I really like");
    expect(says("yes", 1.1, 1.3, 1)).toBe("yes");
    expect(says("true", 2, 2.4, 1)).toBe("true");
    // Somebody nobody has heard of talks when everybody does.
    expect(says("really like", 1.25, 2.1, 7)).toBe("really like");
  });

  it("stay the same when somebody moves an edge of it", () => {
    const words = [
      { text: "It", start: 1, end: 1.1 },
      { text: "is", start: 1.1, end: 1.3 },
      { text: "warm.", start: 1.3, end: 1.8 },
      { text: "And", start: 1.8, end: 2 },
      { text: "dry.", start: 2, end: 2.5 },
    ];
    const says = (text: string, start: number, end: number) =>
      heardIn(words, { text, start, end });
    // Later, earlier, all of it, and as long as people need to read it.
    expect(says("It is warm.", 1.05, 1.8)).toBe("It is warm.");
    expect(says("It is warm.", 1.05, 1.85)).toBe("It is warm.");
    expect(says("It is warm.", 0.4, 1.35)).toBe("It is warm.");
    expect(says("It is warm.", 1, 1.95)).toBe("It is warm.");
    expect(says("And dry.", 1.5, 3)).toBe("And dry.");
    // Other words than those that were said have no times of their own.
    expect(says("It is not warm.", 1, 1.8)).toBeUndefined();
    expect(says("It's warm.", 1, 1.8)).toBeUndefined();
    expect(says("Later", 3, 4)).toBeUndefined();
  });

  it("leave out what takes no time, as its captions do", () => {
    const words = [
      { text: "So", start: 1, end: 1.3 },
      { text: "um", start: 1.3, end: 1.3 },
      { text: "yes", start: 1.3, end: 1.6 },
    ];
    expect(captionsOf(words)).toMatchObject([{ text: "So yes" }]);
    expect(heardIn(words, { text: "So yes", start: 1, end: 1.6 })).toBe(
      "So yes",
    );
  });

  it("are taken out of a caption when they are cut", () => {
    const words = fluently(0);
    const [cue] = captionsOf(words);
    expect(cue.text).toBe("so what I learned in the");
    const [, what, , learned] = words;
    // The cut ends where a word begins, which an even split knows nothing of.
    const cut = {
      id: "cut",
      kind: "manual" as const,
      start: what.start,
      end: learned.start,
    };
    expect(captionWords({ words }, cue, [cut]).tokens.join(" ")).toBe(
      "so learned in the",
    );
  });
});
