import { describe, expect, it } from "vitest";
import { videosOf, type LanguageChoice } from "@/lib/export-shapes";
import { missingIn } from "@/lib/missing-words";
import { createProject, type Clip, type Project } from "@/lib/types";
import { textIn } from "./helpers/texts";

const clip = (id: string, start: number, changes: Partial<Clip> = {}) => ({
  ...{ id, title: id, start, end: start + 10 },
  ...changes,
});
const first = clip("first", 0, {
  headline: "Hello",
  texts: [textIn("note", "Look"), textIn("fire", "🔥")],
  translated: { Spanish: { headline: "Hola" } },
});
const second = clip("second", 10);
const project: Project = {
  ...createProject("Talk", 30, "talk.mp4", 1920, 1080),
  cues: [
    { id: "1", start: 1, end: 3, text: "One", translated: { Spanish: "Uno" } },
    { id: "2", start: 4, end: 6, text: "Two" },
    { id: "3", start: 11, end: 13, text: "Three" },
    // Nobody sees what is said between clips, and nobody translates this.
    { id: "4", start: 25, end: 26, text: "Four" },
    { id: "5", start: 7, end: 8, text: "123" },
  ],
  clips: [first, second],
};
const missing = (
  clips: Clip[],
  languages: LanguageChoice[],
  changes: Partial<Project> = {},
) => {
  const shown = { ...project, ...changes };
  const videos = clips.flatMap((clip) =>
    videosOf(shown, clip, ["own", "1:1"], {}, languages),
  );
  return missingIn(shown, videos).map(({ language, lines }) => [
    language,
    lines.map(({ text }) => text),
  ]);
};

describe("what is not translated yet", () => {
  it("is all that these videos show or bring along", () => {
    expect(missing([first], ["own", "Spanish"])).toEqual([
      ["Spanish", ["Two", "Look"]],
    ]);
    // Each clip only has what is said in it, and every shape has the same.
    expect(missing([first, second], ["Spanish"])).toEqual([
      ["Spanish", ["Two", "Three", "Look"]],
    ]);
    expect(missing([second], ["Spanish"])).toEqual([["Spanish", ["Three"]]]);
  });

  it("is nothing where people see what was said", () => {
    expect(missing([first, second], ["own"])).toEqual([]);
    expect(missing([first], ["original"], { captionSecond: "none" })).toEqual(
      [],
    );
    expect(missingIn(project, [])).toEqual([]);
  });

  it("is nothing once all of it is translated", () => {
    const cues = project.cues.map((cue) => ({
      ...cue,
      translated: { Spanish: "Ya" },
    }));
    const done = { ...first, texts: [textIn("fire", "🔥")] };
    expect(missing([done, second], ["Spanish"], { cues })).toEqual([]);
  });

  it("goes by what is seen in a clip as it was edited", () => {
    expect(missing([first], ["own"], { captionLanguage: "Spanish" })).toEqual([
      ["Spanish", ["Two", "Look"]],
    ]);
    // Also by the language in small letters below the other one.
    const below = {
      ...first,
      appearance: { captionSecond: "Spanish" as const },
    };
    expect(missing([below], ["own"])).toEqual([["Spanish", ["Two", "Look"]]]);
  });

  it("is told language by language", () => {
    const cues = project.cues.map((cue) =>
      cue.id === "2"
        ? { ...cue, translated: { Hindi: "दो", Spanish: "Dos" } }
        : cue,
    );
    const both = missing([first], ["Spanish", "Hindi"], { cues });
    expect(Object.fromEntries(both)).toEqual({
      Hindi: ["One", "Hello", "Look"],
      Spanish: ["Look"],
    });
  });
});
