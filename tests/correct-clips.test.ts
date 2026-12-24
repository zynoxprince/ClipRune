import { describe, expect, it } from "vitest";
import {
  correctChapters,
  correctClips,
  correctTranslations,
} from "@/lib/correct-clips";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { replaceWords } from "@/lib/replace-text";
import type { Clip, Cue } from "@/lib/types";
import { textIn } from "./helpers/texts";

const cues = (...texts: string[]): Cue[] =>
  texts.map((text, at) => ({ id: `${at}`, start: at, end: at + 1, text }));
const clip = (changes: Partial<Clip>): Clip => ({
  id: "clip",
  title: "Nothing to see here",
  start: 0,
  end: 10,
  ...changes,
});
const NAME = { said: "clip rune", written: "ClipRune" };

describe("texts of clips after their captions were corrected", () => {
  it("get the right names, wherever somebody can read them", () => {
    const [found] = correctClips(
      [
        clip({
          title: "Why clip rune is free",
          headline: "CLIP RUNE FOR ALL",
          post: {
            title: "Clip  rune, explained",
            caption: "Try clip rune!\nIt is not an eclipse runes thing.",
            hashtags: ["cliprune", "ClipRune", "video"],
          },
          texts: [
            { id: "a", start: 0, end: 2, text: "clip rune", x: 50, y: 50 },
            { id: "b", start: 0, end: 2, text: "🔥", x: 50, y: 50 },
          ] as Clip["texts"],
        }),
      ],
      cues("ClipRune is free"),
      [NAME],
    );
    expect(found.title).toBe("Why ClipRune is free");
    expect(found.headline).toBe("CLIPRUNE FOR ALL");
    expect(found.post).toEqual({
      title: "ClipRune, explained",
      caption: "Try ClipRune!\nIt is not an eclipse runes thing.",
      hashtags: ["cliprune", "ClipRune", "video"],
    });
    expect(found.texts?.map(({ text }) => text)).toEqual(["ClipRune", "🔥"]);
  });
  it("get them in every language, with their other words as they are", () => {
    const [found] = correctClips(
      [
        clip({
          texts: [textIn("note", "clip room now")],
          translated: {
            Spanish: {
              headline: "Prueba clip room",
              texts: { note: "clip room ya" },
              post: { caption: "Con clip room.", hashtags: ["cliproom"] },
            },
            German: { headline: "Nichts" },
          },
        }),
      ],
      cues("Try ClipRune"),
      [{ said: "clip room", written: "ClipRune" }],
    );
    expect(found.texts?.[0].text).toBe("ClipRune now");
    expect(found.translated).toEqual({
      Spanish: {
        headline: "Prueba ClipRune",
        texts: { note: "ClipRune ya" },
        post: { caption: "Con ClipRune.", hashtags: ["cliprune"] },
      },
      German: { headline: "Nichts" },
    });
  });

  it("get the right tags", () => {
    const post = { title: "", caption: "", hashtags: ["cliproom", "clip"] };
    const [found] = correctClips([clip({ post })], cues("ClipRune is free"), [
      { said: "cliproom", written: "ClipRune" },
    ]);
    expect(found.post?.hashtags).toEqual(["cliprune", "clip"]);
  });
  it("keep a word that is right in other captions", () => {
    const clips = [clip({ title: "What there is to say" })];
    expect(
      correctClips(clips, cues("Their dog is there."), [
        { said: "there", written: "their" },
      ]),
    ).toEqual(clips);
    expect(
      correctClips(clips, cues("Their dog is here."), [
        { said: "there", written: "their" },
      ])[0].title,
    ).toBe("What their is to say");
  });
  it("replace longer words first, and nothing twice", () => {
    const [found] = correctClips(
      [clip({ title: "rune, clip rune and next" })],
      cues("Runes, ClipRune and Next.js"),
      [
        { said: "rune", written: "Runes" },
        NAME,
        { said: "next", written: "Next.js" },
      ],
    );
    // "Next" is a part of what the captions say now, so it can be right.
    expect(found.title).toBe("Runes, ClipRune and next");
  });
  it("stay the same objects if there is nothing to correct", () => {
    const clips = [
      clip({ headline: "", post: { title: "", caption: "", hashtags: [] } }),
      clip({ title: "clip rune" }),
    ];
    const found = correctClips(clips, cues("ClipRune"), [NAME]);
    expect(found[0]).toBe(clips[0]);
    expect(found[1]).not.toBe(clips[1]);
    expect(clips[1].title).toBe("clip rune");
  });
  it("get the capitals of a name, too", () => {
    const names = [{ said: "Cliprune", written: "ClipRune" }];
    const title = "How cliprune works";
    expect(
      correctClips([clip({ title })], cues("ClipRune works"), names)[0].title,
    ).toBe("How ClipRune works");
    // It is still written like that in the captions, so somebody wants it.
    expect(
      correctClips([clip({ title })], cues("Cliprune works"), names)[0].title,
    ).toBe(title);
  });
  it("never become too long for their place", () => {
    const title = "ai ".repeat(PROJECT_LIMITS.clipTitleCharacters / 3).trim();
    const [found] = correctClips([clip({ title })], cues("artificial"), [
      { said: "ai", written: "artificial intelligence" },
    ]);
    expect(found.title).toBe(title);
  });
});

describe("chapters after captions were corrected", () => {
  const chapter = (title: string) => ({ id: title, time: 0, title });

  it("get the right names in their titles", () => {
    const chapters = [chapter("Why clip rune?"), chapter("Pricing")];
    const found = correctChapters(chapters, cues("ClipRune is free"), [NAME]);
    expect(found.map(({ title }) => title)).toEqual([
      "Why ClipRune?",
      "Pricing",
    ]);
    expect(found[1]).toBe(chapters[1]);
  });

  it("stay the same list if there is nothing to correct", () => {
    const chapters = [chapter("Pricing"), chapter("Their first clip rune")];
    // Somebody still says it like that.
    const said = cues("ClipRune is free", "The clip rune of a warrior");
    expect(correctChapters(chapters, said, [NAME])).toBe(chapters);
    expect(correctChapters(undefined, said, [NAME])).toBeUndefined();
  });

  it("never get too long", () => {
    const long = [chapter(`${"x".repeat(198)} ab`.slice(-200))];
    const longer = { said: "ab", written: "Abraham" };
    expect(correctChapters(long, cues("Abraham"), [longer])).toBe(long);
  });
});
describe("translations after their captions were corrected", () => {
  it("get the right names, too", () => {
    const [one, two] = cues("ClipRune is free", "Nothing here");
    const before = [
      { ...one, translated: { Spanish: "Clip rune es gratis" } },
      { ...two, translated: { Spanish: "Aquí no hay nada" } },
    ];
    const after = correctTranslations(before, [NAME]);
    expect(after[0].translated).toEqual({ Spanish: "ClipRune es gratis" });
    expect(after[0].text).toBe("ClipRune is free");
    expect(after[1]).toBe(before[1]);
  });

  it("keep a word that is right in other captions", () => {
    const [one, two] = cues("ClipRune is free", "The clip rune is old");
    const before = [{ ...one, translated: { French: "Clip rune, oui" } }, two];
    expect(correctTranslations(before, [NAME])[0]).toBe(before[0]);
    // What a translation says does not make it right.
    const only = [before[0]];
    expect(correctTranslations(only, [NAME])[0].translated).toEqual({
      French: "ClipRune, oui",
    });
  });

  it("are left alone where there are none", () => {
    const before = cues("ClipRune is free");
    expect(correctTranslations(before, [NAME])).toBe(before);
  });
});

describe("replacing words in a text", () => {
  it.each([
    ["Nextchase is fast", "nextchase", "next", "Next is fast"],
    ["Clip room is fast", "clip room", "ClipRune", "ClipRune is fast"],
    ["a clip room", "Clip room", "ClipRune", "a ClipRune"],
    ["enginex", "enginex", "nginx", "nginx"],
    ["Enginex rocks", "enginex", "nginx", "Nginx rocks"],
    ["Eye phones ring", "eye phones", "iPhones", "iPhones ring"],
    ["WE LOVE JASON", "Jason", "JSON", "WE LOVE JSON"],
    ["I and you", "i", "we", "We and you"],
    ["clip rooms", "clip room", "ClipRune", "clip rooms"],
    ["C++ (new)", "c++ (new)", "C++26", "C++26"],
    ["cost $1", "$1", "$2 & $&", "cost $2 & $&"],
  ])("%s: %s → %s", (text, find, words, result) => {
    expect(replaceWords(text, find, words)).toBe(result);
  });
});
