import { describe, expect, it } from "vitest";
import { cueIn } from "@/lib/caption-languages";
import { captionWords, secondLine } from "@/lib/caption-words";
import { spokenWords } from "@/lib/word-times";
import { wordsOf } from "@/lib/sentences";
import { speechChunksToCues } from "@/lib/transcript";
import type { Cue, Cut, Word } from "@/lib/types";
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
  spokenWords({ words }, cue, wordsOf(cue.text))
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
    // Nobody says anything at this time.
    expect(says("Later", 3, 4)).toBeUndefined();
  });

  describe("after somebody has corrected it", () => {
    const words: Word[] =
      "Today um I show you clip rune and super base on cooper netties"
        .split(" ")
        .map((text, at) => ({ text, start: at, end: at + 0.8 }));
    const cue = { start: 0, end: 12.8 };
    /** Each word that is written, along with what was heard then. */
    const follow = (text: string, during = cue) =>
      spokenWords({ words }, during, wordsOf(text))?.map(
        ({ text, start, end }) => [
          text,
          Math.round(start * 100) / 100,
          Math.round(end * 100) / 100,
        ],
      );

    it("still has the times of all other words", () => {
      expect(
        follow("Today, I show you ClipRune and Supabase on Kubernetes."),
      ).toEqual([
        ["Today", 0, 0.8],
        ["I", 2, 2.8],
        ["show", 3, 3.8],
        ["you", 4, 4.8],
        ["clip rune", 5, 6.8],
        ["and", 7, 7.8],
        ["super base", 8, 9.8],
        ["on", 10, 10.8],
        ["cooper netties", 11, 12.8],
      ]);
    });

    it("shares the time of a word among those that are there instead", () => {
      const during = { start: 5, end: 7.8 };
      expect(follow("clip rune and", during)).toHaveLength(3);
      // More of them than were heard, and less.
      expect(follow("our clip rune, and", during)).toEqual([
        ["clip", 5, 5.34],
        ["clip", 5.34, 5.8],
        ["rune", 6, 6.8],
        ["and", 7, 7.8],
      ]);
      expect(follow("clip rune and that", during)).toEqual([
        ["clip", 5, 5.8],
        ["rune", 6, 6.8],
        ["and", 7, 7.34],
        ["and", 7.34, 7.8],
      ]);
      expect(follow("clip and", during)).toEqual([
        ["clip", 5, 5.8],
        ["and", 7, 7.8],
      ]);
      // One word is enough if it has the same letters.
      expect(follow("ClipRune!", { start: 5, end: 6.8 })).toEqual([
        ["clip rune", 5, 6.8],
      ]);
      expect(follow("Kubernetes!", { start: 11, end: 12.8 })).toBeUndefined();
    });

    it("has no times if it says something else", () => {
      expect(
        follow("Hoy les muestro ClipRune y Supabase en Kubernetes."),
      ).toBeUndefined();
      expect(follow("Hoy les muestro")).toBeUndefined();
      // The one word that is the same in both does not mean much.
      expect(
        follow("sur cooper, clair et net", { start: 7, end: 12.8 }),
      ).toBeUndefined();
      // Nobody corrects single words in a whole text.
      const long: Word[] = Array.from({ length: 90 }, (_, at) => ({
        ...{ text: `word${at}`, start: at, end: at + 1 },
      }));
      const text = long.map(({ text }) => text);
      const during = { start: 0, end: 90 };
      expect(spokenWords({ words: long }, during, text)).toEqual(long);
      expect(spokenWords({ words: long }, during, text.slice(1))).toBeNull();
    });

    it("leaves the end of a word before it to the other caption", () => {
      expect(follow("ClipRune and", { start: 4.7, end: 7.8 })).toEqual([
        ["clip rune", 5, 6.8],
        ["and", 7, 7.8],
      ]);
      expect(follow("ClipRune", { start: 4.7, end: 6.8 })).toEqual([
        ["clip rune", 5, 6.8],
      ]);
    });

    it("shows only what is heard once words are cut", () => {
      const text = "Today I show you ClipRune and Supabase";
      const during = { id: "all", text, start: 0, end: 9.8 };
      const cut = (start: number, end: number, kind: Cut["kind"] = "manual") =>
        captionWords({ words }, during, [{ kind, start, end }]);
      expect(cut(4.9, 6.9)).toEqual({
        tokens: ["Today", "I", "show", "you", "and", "Supabase"],
        said: ["Today", "I", "show", "you", "and", "Supabase"],
        timings: [
          [0, 0.8],
          [2, 2.8],
          [3, 3.8],
          [4, 4.8],
          [7, 7.8],
          [8, 9.8],
        ],
        trimmed: true,
      });
      // Nobody reads this word, so nothing of the caption is gone.
      expect(cut(0.9, 1.9, "filler")).toMatchObject({
        tokens: text.split(" "),
        trimmed: false,
      });
    });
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

describe("the line below a caption", () => {
  const words = fluently(0);
  const [first, second, third] = captionsOf(words);
  const cue: Cue = {
    ...first,
    translated: { Spanish: "lo que aprendí", French: first.text },
  };
  const french: Cue = { ...third, translated: { French: "En français" } };
  const project = { words, cues: [cue, second, french] };
  const below = (captionLanguage?: string, captionSecond?: string, at = 0) =>
    secondLine(
      { ...project, captionLanguage, captionSecond } as typeof project,
      project.cues[at],
    );

  it("says the same in another language", () => {
    expect(below(undefined, "Spanish")).toEqual({
      ...{ text: "lo que aprendí", language: "Spanish" },
    });
    expect(below("Spanish", "original")).toEqual({
      ...{ text: first.text, language: undefined },
    });
    expect(below("original", "none")).toBeUndefined();
  });

  it("is not there where it would say the very same", () => {
    // Nobody has translated this one…
    expect(below(undefined, "Spanish", 1)).toBeUndefined();
    expect(below("Spanish", "original", 1)).toBeUndefined();
    expect(below("French", "Spanish", 1)).toBeUndefined();
    expect(below("French", "Spanish", 2)).toBeUndefined();
    expect(below("French", "original", 2)?.text).toBe(third.text);
    // …and this one is the same in both.
    expect(below(undefined, "French")).toBeUndefined();
  });

  it("leaves out what a clip leaves out of the original", () => {
    const [so, what, , learned] = words;
    const cut = { kind: "manual" as const, start: so.start, end: what.end };
    const cut2 = { ...cut, start: first.start, end: first.end };
    const shown = (captionLanguage: "Spanish" | "original", cuts: Cut[]) =>
      secondLine(
        {
          ...{ ...project, captionLanguage },
          captionSecond: captionLanguage === "Spanish" ? "original" : "Spanish",
        },
        cue,
        cuts,
      )?.text;
    expect(learned.text).toBe("learned");
    expect(shown("Spanish", [cut])).toBe("I learned in the");
    // A translation is left without its share of them.
    expect(shown("original", [cut])).toBe("aprendí");
    expect(shown("original", [cut2])).toBeUndefined();
  });
});

describe("captions that somebody has translated", () => {
  it("never have the times of words that nobody has said", () => {
    const words = fluently(0);
    const [cue] = captionsOf(words);
    // As many words as were heard, some of them even the same.
    const text = "so lo que aprendí in the";
    expect(captionWords({ words }, { ...cue, text }).timings).not.toBeNull();
    const other = cueIn({ ...cue, translated: { Spanish: text } }, "Spanish");
    expect(captionWords({ words }, other)).toMatchObject({
      ...{ timings: null, trimmed: false, tokens: text.split(" ") },
    });
  });
});
