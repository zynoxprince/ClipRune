import { describe, expect, it } from "vitest";
import {
  asWritten,
  cueIn,
  cuesIn,
  inLanguage,
  isTranslated,
  languagesInUse,
  languagesOf,
  mapTranslations,
  secondLanguage,
  translate,
  translationsOfParts,
  untranslated,
  withoutLanguage,
  withTranslation,
} from "../src/lib/caption-languages";
import { createProject, type Clip, type Cue } from "../src/lib/types";

const cue = (id: string, text: string, changes: Partial<Cue> = {}): Cue => ({
  ...{ id, text, start: Number(id), end: Number(id) + 1 },
  ...changes,
});
const HELLO = cue("0", "Hello", {
  keywords: ["hello"],
  emoji: "👋",
  speaker: 1,
  translated: { Spanish: "Hola", French: "Bonjour" },
});
const BYE = cue("1", "Goodbye", { translated: { Spanish: "Adiós" } });
const CUES = [HELLO, BYE, cue("2", "Later")];
const project = (changes = {}) => ({
  ...createProject("Talk", 10, "talk.mp4", 1920, 1080),
  cues: CUES,
  ...changes,
});
const clip = (appearance?: Clip["appearance"]): Clip => ({
  ...{ id: "a", title: "A", start: 0, end: 5, appearance },
});

describe("what captions say in other languages", () => {
  it("is what somebody has translated, or else what was said", () => {
    const { keywords, ...rest } = HELLO;
    void keywords;
    // Key words, unlike everything else, belong to the words that were said.
    expect(cueIn(HELLO, "Spanish")).toEqual({ ...rest, text: "Hola" });
    expect(cueIn(BYE, "French")).toBe(BYE);
    expect(cueIn(HELLO)).toBe(HELLO);
    const blank = cue("3", "Hi", { translated: { Spanish: "" } });
    expect(cueIn(blank, "Spanish")).toBe(blank);
    expect(cuesIn(CUES, "Spanish").map(({ text }) => text)).toEqual([
      ...["Hola", "Adiós", "Later"],
    ]);
  });

  it("is the same object every time, so nothing is worked out twice", () => {
    expect(cueIn(HELLO, "Spanish")).toBe(cueIn(HELLO, "Spanish"));
    expect(cueIn(HELLO, "Spanish")).not.toBe(cueIn(HELLO, "French"));
    expect(cuesIn(CUES, "French")).toBe(cuesIn(CUES, "French"));
    expect(cuesIn(CUES, "French")).not.toBe(cuesIn(CUES, "Spanish"));
    expect(cuesIn(CUES)).toBe(CUES);
    // Changing one of them leaves the others as they are.
    const next = [HELLO, translate(BYE, "Spanish", "Chao")];
    expect(cuesIn(next, "Spanish")[0]).toBe(cuesIn(CUES, "Spanish")[0]);
  });

  it("knows which languages there are", () => {
    expect(languagesOf(CUES)).toEqual(["French", "Spanish"]);
    expect(languagesOf(CUES)).toBe(languagesOf(CUES));
    expect(languagesOf([])).toEqual([]);
  });

  it("finds what nobody has translated yet", () => {
    expect(untranslated(CUES, "Spanish")).toEqual([CUES[2]]);
    expect(untranslated(CUES, "French")).toEqual([BYE, CUES[2]]);
    // Nobody has to translate a number, or a note.
    const same = ["  ", "100 %", "♪ ♪", "…"].map((text) => cue("3", text));
    expect(untranslated(same, "French")).toEqual([]);
  });
});

describe("changing a translation", () => {
  it("keeps the others", () => {
    expect(translate(HELLO, "Spanish", "Buenas").translated).toEqual({
      ...{ Spanish: "Buenas", French: "Bonjour" },
    });
    expect(translate(CUES[2], "Hindi", "बाद में").translated).toEqual({
      Hindi: "बाद में",
    });
  });

  it("keeps spaces while somebody types, but no empty text", () => {
    expect(translate(BYE, "Spanish", "Adiós ").translated).toEqual({
      Spanish: "Adiós ",
    });
    expect(translate(BYE, "Spanish", " ")).toEqual(cue("1", "Goodbye"));
    expect("translated" in translate(BYE, "Spanish", "")).toBe(false);
    expect(translate(HELLO, "French", "").translated).toEqual({
      Spanish: "Hola",
    });
  });

  it("is no change where it says the same already", () => {
    expect(translate(BYE, "Spanish", "Adiós")).toBe(BYE);
    expect(translate(CUES[2], "Spanish", " ")).toBe(CUES[2]);
    expect(mapTranslations(HELLO, (text) => text)).toBe(HELLO);
  });

  it("finds its captions by their ids", () => {
    const texts = new Map([
      ["2", "Luego"],
      ["9", "Nadie"],
    ]);
    const next = withTranslation(CUES, "Spanish", texts);
    expect(next.map(({ translated }) => translated?.Spanish)).toEqual([
      ...["Hola", "Adiós", "Luego"],
    ]);
    expect(next[0]).toBe(HELLO);
  });

  it("takes a language out of all captions", () => {
    const next = withoutLanguage(CUES, "Spanish");
    expect(languagesOf(next)).toEqual(["French"]);
    expect(next[1]).toEqual(cue("1", "Goodbye"));
    expect(next.map(({ text }) => text)).toEqual(CUES.map(({ text }) => text));
  });

  it("can say all of them in another way", () => {
    const loud = mapTranslations(HELLO, (text, language) =>
      language === "French" ? "" : text.toUpperCase(),
    );
    expect(loud.translated).toEqual({ Spanish: "HOLA" });
    expect(loud.text).toBe("Hello");
  });

  it("gives every part of a caption its share", () => {
    const parts = translationsOfParts(
      {
        translated: {
          Spanish: "El mayor error fue pensar en el dinero",
          French: "Oui",
        },
      },
      ["The biggest mistake was", "to think about money"],
    );
    expect(parts).toEqual([
      { translated: { Spanish: "El mayor error fue pensar", French: "Oui" } },
      { translated: { Spanish: "en el dinero", French: "Oui" } },
    ]);
    // Nothing is written where there was nothing.
    expect(translationsOfParts({}, ["One", "Two"])).toEqual([{}, {}]);
  });
});

describe("the languages that somebody sees", () => {
  it("is what was said unless somebody has chosen another one", () => {
    const said = project();
    expect(asWritten(said)).toBe(said);
    expect(inLanguage(said)).toBe(said);
    const spanish = asWritten(project({ captionLanguage: "Spanish" }));
    expect(spanish.language).toBe("Spanish");
    expect(spanish.cues).toBe(cuesIn(CUES, "Spanish"));
  });

  it("is what was said where no caption has the chosen one", () => {
    const german = project({ captionLanguage: "German" });
    expect(asWritten(german)).toBe(german);
  });

  it("has a second language only if that says something else", () => {
    const second = (captionLanguage?: string, captionSecond?: string) =>
      secondLanguage(project({ captionLanguage, captionSecond }));
    expect(second()).toBeUndefined();
    expect(second("original", "none")).toBeUndefined();
    expect(second(undefined, "Spanish")).toBe("Spanish");
    expect(second("Spanish", "French")).toBe("French");
    expect(second("Spanish", "original")).toBe("original");
    expect(second("Spanish", "Spanish")).toBeUndefined();
    expect(second("original", "original")).toBeUndefined();
    expect(second(undefined, "original")).toBeUndefined();
    // Nobody has translated anything into German.
    expect(second("original", "German")).toBeUndefined();
    expect(second("German", "original")).toBeUndefined();
    expect(second("German", "Spanish")).toBe("Spanish");
  });

  it("knows whether anything is seen that nobody said", () => {
    expect(isTranslated(project())).toBe(false);
    expect(isTranslated(project({ captionSecond: "Spanish" }))).toBe(true);
    expect(isTranslated(project({ captionLanguage: "Spanish" }))).toBe(true);
    expect(isTranslated(project({ captionLanguage: "German" }))).toBe(false);
  });

  it("looks at every clip", () => {
    expect(languagesInUse(project())).toEqual([]);
    expect(
      languagesInUse(
        project({
          captionSecond: "Spanish",
          clips: [
            clip(),
            clip({ captionLanguage: "French", captionSecond: "original" }),
            clip({ captionLanguage: "Spanish", captionSecond: "none" }),
          ],
        }),
      ),
    ).toEqual(["Spanish", "French"]);
  });
});
