import { describe, expect, it } from "vitest";
import { cueIn } from "@/lib/caption-languages";
import { captionWords } from "@/lib/caption-words";
import type { LanguageName } from "@/lib/languages";
import type { Cue, Cut, Word } from "@/lib/types";
import { caption, spoken } from "./helpers/said";

const SAID = "The biggest mistake that I made was the money.";
const words = spoken(SAID);
const spanish = "El error más grande que yo cometí fue el dinero.";
/** Cuts words out by their number, as somebody does it in the text. */
const without = (
  first: number,
  last = first,
  kind: Cut["kind"] = "manual",
) => ({
  ...{ kind, start: first / 2, end: last / 2 + 0.45 },
});
const seen = (
  cuts: Cut[],
  {
    text = spanish,
    said = SAID,
    heard = words,
    language = "Spanish",
    ...settings
  }: {
    text?: string;
    said?: string;
    heard?: Word[];
    language?: LanguageName;
    bleepList?: string[];
  } = {},
) => {
  const cue: Cue = { ...caption(said), translated: { [language]: text } };
  const other = cueIn(cue, language);
  return captionWords(
    { words: heard, cues: [other], ...settings },
    other,
    cuts,
  );
};
const textOf = (...given: Parameters<typeof seen>) =>
  seen(...given).tokens.join(" ");

describe("a translation of what is cut out of a clip", () => {
  it("loses its share at the beginning, in the middle and at the end", () => {
    expect(textOf([without(3, 5)])).toBe("El error más grande fue el dinero.");
    expect(textOf([without(6, 8)])).toBe("El error más grande que yo cometí");
    expect(textOf([without(0, 5)])).toBe("Fue el dinero.");
    expect(textOf([without(0, 2), without(6, 8)])).toBe("Que yo cometí");
  });

  it("is seen while somebody says the rest", () => {
    const { timings, said, trimmed } = seen([without(3, 5)]);
    expect(said.join(" ")).toBe("El error más grande fue el dinero.");
    expect(trimmed).toBe(true);
    const [first, , , fourth, fifth, , last] = timings!;
    // "The biggest mistake" is over after 1.4 seconds…
    expect(first[0]).toBe(0);
    expect(fourth[1]).toBeCloseTo(1.4);
    // …and "was the money" begins after 3 seconds.
    expect(fifth[0]).toBeCloseTo(3);
    expect(last[1]).toBeCloseTo(4.4);
  });

  it("is gone with all of the original", () => {
    expect(seen([without(0, 8)])).toMatchObject({ tokens: [], trimmed: true });
  });

  it("stays as it is where nobody has cut out a word", () => {
    const whole = { tokens: spanish.split(" "), timings: null, trimmed: false };
    expect(seen([])).toMatchObject(whole);
    // These are between words, or not in this caption at all.
    expect(seen([without(20)])).toMatchObject(whole);
    const between: Cut = { kind: "manual", start: 0.41, end: 0.49 };
    expect(seen([between])).toMatchObject(whole);
    // A bit of a word does not take all of it along.
    const begun: Cut = { kind: "manual", start: 0.45, end: 0.6 };
    expect(seen([begun])).toMatchObject(whole);
    // Breaks and hesitations are in the sound, not in a translation…
    expect(seen([without(3, 5, "pause")])).toMatchObject(whole);
    expect(seen([without(3, 5, "filler")])).toMatchObject(whole);
    // …unless somebody has translated them, too.
    const text = `Eh, ${spanish}`;
    expect(textOf([without(3, 5, "filler")], { text })).toBe(spanish);
    expect(textOf([without(3, 5, "pause")], { text })).toBe(text);
  });

  it("stays whole where there are too few words to share", () => {
    const { tokens, timings } = seen([without(1, 2), without(5, 8)], {
      text: "Dinero, nada más",
    });
    expect(tokens).toEqual(["Dinero,", "nada", "más"]);
    expect(timings![0][0]).toBe(0);
    expect(timings![2][1]).toBeCloseTo(2.4);
    expect(textOf([without(0, 8)], { text: "Dinero" })).toBe("");
  });

  it("goes by estimated times where nobody knows the words", () => {
    // Nine words in 4.4 seconds; the last three of them are cut.
    const cuts: Cut[] = [{ kind: "manual", start: 2.95, end: 4.4 }];
    expect(textOf(cuts, { heard: [] })).toBe(
      "El error más grande que yo cometí",
    );
  });

  it("can be divided without spaces, too", () => {
    const text = "正直に言うと、私が犯した最大の間違いはお金でした。";
    const left = textOf([without(6, 8)], { text, language: "Japanese" });
    expect(text.startsWith(left)).toBe(true);
    expect(left.length).toBeGreaterThan(8);
    expect(left.length).toBeLessThan(text.length - 3);
  });

  it("still has its stars", () => {
    const bleepList = ["dinero", "cometí"];
    expect(textOf([without(3, 5)], { bleepList })).toBe(
      "El error más grande fue el ******.",
    );
    const { said, tokens } = seen([without(6, 8)], { bleepList });
    expect(tokens[6]).toBe("******");
    expect(said[6]).toBe("cometí");
    // Signs of Hindi are parts of a letter.
    const hindi = {
      ...{ text: "मेरी सबसे बड़ी गलती पैसा थी।", bleepList: ["गलती"] },
      language: "Hindi" as const,
    };
    expect(textOf([without(6, 8)], hindi)).toBe("मेरी सबसे बड़ी ***");
  });

  it("is worked out once, and again when anything changes", () => {
    const cue = cueIn(
      { ...caption(SAID), translated: { Spanish: spanish } },
      "Spanish",
    );
    const project = { words, cues: [cue] };
    const text = (cuts: Cut[], words = project.words) =>
      captionWords({ ...project, words }, cue, cuts).tokens.join(" ");
    const cuts = [without(3, 5)];
    expect(text(cuts)).toBe("El error más grande fue el dinero.");
    expect(text(cuts)).toBe("El error más grande fue el dinero.");
    expect(text([without(0, 5)])).toBe("Fue el dinero.");
    expect(text(cuts)).toBe("El error más grande fue el dinero.");
    // The words are said later than somebody thought, so others are cut out.
    const later = words.map((word) => ({
      ...word,
      start: word.start + 1,
      end: word.end + 1,
    }));
    expect(text(cuts, later)).not.toBe(text(cuts));
    expect(text([])).toBe(spanish);
  });
});
