import { describe, expect, it } from "vitest";
import { cuesIn, languagesOf, secondLanguage } from "@/lib/caption-languages";
import { clipLines } from "@/lib/translate-clips";
import {
  allLines,
  captionsIn,
  saysMore,
  showTranslation,
  withoutTranslation,
} from "@/lib/translation-edits";
import type { LanguageName } from "@/lib/languages";
import {
  createProject,
  type Clip,
  type Project,
  type TranslationRun,
} from "@/lib/types";

const clip = (id: string, appearance?: Clip["appearance"]): Clip => ({
  ...{ id, title: id, start: 0, end: 4, appearance },
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 10, "talk.mp4", 1920, 1080),
  cues: [
    { id: "a", start: 0, end: 2, text: "Hello" },
    { id: "b", start: 2, end: 4, text: "Bye", translated: { French: "Salut" } },
  ],
  ...changes,
});
const HOLA = new Map([["a", "Hola"]]);
const settingsOf = ({ captionLanguage, captionSecond }: Partial<Project>) => [
  ...[captionLanguage, captionSecond],
];

describe("captions in one more language", () => {
  it("are seen in it, by themselves or with the original", () => {
    const only = showTranslation(project(), "Spanish", HOLA, { both: false });
    expect(settingsOf(only)).toEqual(["Spanish", "none"]);
    expect(cuesIn(only.cues, "Spanish").map(({ text }) => text)).toEqual([
      ...["Hola", "Bye"],
    ]);
    const both = showTranslation(project(), "Spanish", HOLA, { both: true });
    expect(settingsOf(both)).toEqual(["original", "Spanish"]);
    expect(both.cues).toEqual(only.cues);
    // What was said is never lost.
    expect(only.cues.map(({ text }) => text)).toEqual(["Hello", "Bye"]);
    expect(languagesOf(only.cues)).toEqual(["French", "Spanish"]);
  });

  it("are seen in every clip, whatever these had before", () => {
    const clips = [
      clip("a", { captionLanguage: "French", accent: "#ffffff" }),
      clip("b", { captionSecond: "French" }),
      clip("c"),
    ];
    const next = showTranslation(project({ clips }), "Spanish", HOLA, {
      both: false,
    });
    expect(next.clips.map(({ appearance }) => appearance)).toEqual([
      ...[{ accent: "#ffffff" }, undefined, undefined],
    ]);
  });

  it("keep their places if both of them are there already", () => {
    const seen = project({
      ...{ captionLanguage: "Spanish", captionSecond: "original" },
      clips: [clip("a", { captionSecond: "none" })],
    });
    const next = showTranslation(seen, "Spanish", HOLA, { both: true });
    expect(settingsOf(next)).toEqual(["Spanish", "original"]);
    expect(next.clips).toBe(seen.clips);
    expect(next.cues[0].translated).toEqual({ Spanish: "Hola" });
    // Only one of them is another wish.
    expect(
      settingsOf(showTranslation(seen, "Spanish", HOLA, { both: false })),
    ).toEqual(["Spanish", "none"]);
    // It was the only one so far.
    expect(
      settingsOf(
        showTranslation(
          project({ captionLanguage: "Spanish" }),
          ...(["Spanish", HOLA, { both: true }] as const),
        ),
      ),
    ).toEqual(["original", "Spanish"]);
    // This one was not there yet.
    expect(
      settingsOf(showTranslation(seen, "French", new Map(), { both: true })),
    ).toEqual(["original", "French"]);
  });
});

describe("the language of captions", () => {
  it("changes, and stays below them if it was seen there", () => {
    expect(captionsIn({}, "Spanish")).toEqual({ captionLanguage: "Spanish" });
    expect(captionsIn({ captionSecond: "French" }, "Spanish")).toEqual({
      captionLanguage: "Spanish",
    });
    expect(captionsIn({ captionSecond: "Spanish" }, "Spanish")).toEqual({
      ...{ captionLanguage: "Spanish", captionSecond: "original" },
    });
    expect(
      captionsIn(
        { captionLanguage: "Spanish", captionSecond: "original" },
        "original",
      ),
    ).toEqual({ captionLanguage: "original", captionSecond: "Spanish" });
  });
});

describe("a language that nobody wants anymore", () => {
  it("is gone from captions, and from what is seen of them", () => {
    const before = project({
      ...{ captionLanguage: "French", captionSecond: "original" },
      clips: [
        clip("a", { captionLanguage: "French", captionSecond: "Spanish" }),
        clip("b", { captionSecond: "French" }),
        clip("c"),
      ],
    });
    const remove = (language: LanguageName): Project => ({
      ...before,
      ...withoutTranslation(before, language),
    });
    const next = remove("French");
    expect(languagesOf(next.cues)).toEqual([]);
    expect(settingsOf(next)).toEqual([undefined, "original"]);
    expect(secondLanguage(next)).toBeUndefined();
    expect(next.clips.map(({ appearance }) => appearance)).toEqual([
      ...[{ captionSecond: "Spanish" }, undefined, undefined],
    ]);
    expect(next.clips[2]).toBe(before.clips[2]);
    // Others stay.
    const other = remove("Spanish");
    expect(other.cues).toEqual(before.cues);
    expect(settingsOf(other)).toEqual(["French", "original"]);
    expect(other.clips[0].appearance).toEqual({ captionLanguage: "French" });
    expect(other.clips.slice(1)).toEqual(before.clips.slice(1));
  });
});

describe("what is written on clips", () => {
  const titled: Clip = { ...clip("a"), headline: "Good morning" };
  const plain = clip("b");
  const before = project({ clips: [titled, plain] });
  const [title] = clipLines([titled]);
  const both = new Map([...HOLA, [title.id, "Buenos días"]]);
  const show = (texts: ReadonlyMap<string, string>) =>
    showTranslation(before, "Spanish", texts, { both: false });

  it("is translated along with captions", () => {
    const next = show(both);
    expect(next.clips[0]).toEqual({
      ...titled,
      translated: { Spanish: { headline: "Buenos días" } },
    });
    expect(next.clips[1]).toEqual(plain);
    expect(next.cues[0].translated).toEqual({ Spanish: "Hola" });
    expect(settingsOf(next)).toEqual(["Spanish", "none"]);
  });

  it("goes with them if nobody wants that language anymore", () => {
    const next = { ...before, ...withoutTranslation(show(both), "Spanish") };
    expect(next.clips).toEqual(before.clips);
    expect(next.cues).toEqual(before.cues);
  });

  it("comes first in all that there is to say", () => {
    expect(allLines(before).map(({ id }) => id)).toEqual([title.id, "a", "b"]);
  });

  describe("in a translation that is saved", () => {
    const run = (changes: Partial<TranslationRun> = {}): TranslationRun => ({
      ...{ id: "run", createdAt: 1, model: "test/model" },
      ...{ language: "Spanish", status: "complete" },
      source: [title, before.cues[0]],
      translated: [
        { id: title.id, text: "Buenos días" },
        { id: "a", text: "Hola" },
      ],
      ...changes,
    });

    it("is worth using as long as any of it is not there", () => {
      expect(saysMore(before, run())).toBe(true);
      expect(saysMore(show(HOLA), run())).toBe(true);
      expect(saysMore(show(new Map([[title.id, "Buenos días"]])), run())).toBe(
        true,
      );
      expect(saysMore(show(both), run())).toBe(false);
    });

    it("is worth it if somebody has changed that since", () => {
      const other = show(new Map([...both, ["a", "Buenas"]]));
      expect(saysMore(other, run())).toBe(true);
      const heading = show(new Map([...both, [title.id, "Buenas"]]));
      expect(saysMore(heading, run())).toBe(true);
    });

    it("is not worth it for words that are not there anymore", () => {
      const cues = before.cues.map((cue) => ({ ...cue, text: "New" }));
      const clips = [{ ...titled, headline: "New" }];
      expect(saysMore({ cues, clips }, run())).toBe(false);
      expect(saysMore(before, run({ translated: [] }))).toBe(false);
    });
  });
});
