import { describe, expect, it } from "vitest";
import { countMatches, replaceInCues } from "../src/lib/replace-text";
import type { Cue } from "../src/lib/types";

const cue = (id: string, text: string, more: Partial<Cue> = {}): Cue => ({
  id,
  text,
  start: 0,
  end: 1,
  ...more,
});

describe("find and replace in captions", () => {
  it("replaces every occurrence and leaves other captions untouched", () => {
    const cues = [
      cue("a", "Clip rune is great. I love clip rune!"),
      cue("b", "Nothing to see here"),
    ];
    const result = replaceInCues(cues, "clip rune", "ClipRune");
    expect(result.count).toBe(2);
    expect(result.cues[0].text).toBe("ClipRune is great. I love ClipRune!");
    expect(result.cues[1]).toBe(cues[1]);
  });
  it("treats the typed text and its replacement literally", () => {
    const result = replaceInCues(
      [cue("a", "It costs $5 (or less?)")],
      "$5 (or less?)",
      "$& \\1",
    );
    expect(result.cues[0].text).toBe("It costs $& \\1");
  });
  it("can respect case and whole words in any script", () => {
    const cues = [cue("a", "Art, start, ART"), cue("b", "über Übermut")];
    expect(countMatches(cues, "art")).toBe(3);
    expect(countMatches(cues, "art", { matchCase: true })).toBe(1);
    expect(countMatches(cues, "art", { wholeWords: true })).toBe(2);
    expect(countMatches(cues, "über", { wholeWords: true })).toBe(1);
    expect(countMatches(cues, "über")).toBe(2);
  });
  it("matches across line breaks inside a caption", () => {
    expect(countMatches([cue("a", "hello\nworld")], "hello world")).toBe(1);
  });
  it("tidies spaces and drops captions left empty by a removal", () => {
    const result = replaceInCues(
      [cue("a", "So um this is um it"), cue("b", "Um")],
      "um",
      "",
      { wholeWords: true },
    );
    expect(result.count).toBe(3);
    expect(result.cues).toEqual([cue("a", "So this is it")]);
  });
  it("keeps highlighted words in step with the new text", () => {
    const [changed] = replaceInCues(
      [cue("a", "Try Clipper today", { keywords: ["clipper", "today"] })],
      "Clipper",
      "ClipRune",
    ).cues;
    expect(changed.keywords).toEqual(["cliprune", "today"]);
  });
  it("only changes the language that somebody sees", () => {
    const cues = [
      cue("a", "The car is red", {
        translated: { French: "Oui, car il est rouge", Spanish: "Es rojo" },
      }),
      cue("b", "Car", { translated: { French: "Car" } }),
      cue("c", "No car", { keywords: ["car"] }),
    ];
    expect(countMatches(cues, "car")).toBe(3);
    expect(countMatches(cues, "car", { language: "French" })).toBe(2);
    expect(countMatches(cues, "car", { language: "German" })).toBe(0);
    const own = replaceInCues(cues, "car", "truck").cues;
    expect(own[0]).toEqual({ ...cues[0], text: "The truck is red" });
    expect(own[2].keywords).toEqual(["truck"]);
    const { cues: french, count } = replaceInCues(cues, "car", "parce que", {
      language: "French",
    });
    expect(count).toBe(2);
    expect(french[0]).toEqual({
      ...cues[0],
      translated: { French: "Oui, parce que il est rouge", Spanish: "Es rojo" },
    });
    expect(french[1].text).toBe("Car");
    expect(french[2]).toBe(cues[2]);
    // A caption without a word is gone, but one without a translation is not.
    expect(replaceInCues(cues, "Car", "", { matchCase: true }).cues).toEqual([
      ...[cues[0], cues[2]],
    ]);
    expect(
      replaceInCues(cues, "Car", "", { matchCase: true, language: "French" })
        .cues,
    ).toEqual([cues[0], cue("b", "Car"), cues[2]]);
  });
  it("does nothing for blank searches", () => {
    const cues = [cue("a", "one two")];
    expect(replaceInCues(cues, "  ", "x")).toEqual({ cues, count: 0 });
  });
});
