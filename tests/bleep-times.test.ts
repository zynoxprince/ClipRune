import { describe, expect, it } from "vitest";
import {
  hiddenIn,
  hiddenInClip,
  hiddenTimes,
  isHidden,
  wantsPauses,
  type Bleeped,
} from "@/lib/bleep-times";
import type { ClipRange } from "@/lib/cuts";
import { clipWords } from "@/lib/text-cuts";
import type { Bleep, Cut } from "@/lib/types";
import { caption, spoken } from "./helpers/said";

const TEXT = "what the fuck this shit is damn good";
const all = { start: 0, end: 60 };
const heard: Bleeped = { cues: [caption(TEXT)], words: spoken(TEXT) };
/** The same ones, of which only the captions are known. */
const written: Bleeped = { cues: [caption(TEXT)] };
const hidden = (settings: Partial<Bleeped>, project = heard, range = all) =>
  hiddenIn({ ...project, ...settings }, range);
const texts = (...of: Parameters<typeof hidden>) =>
  hidden(...of).map(({ text }) => text);
const near = (values: readonly number[]) =>
  values.map((value) => expect.closeTo(value, 6));

describe("what nobody gets to hear", () => {
  it("is nothing until somebody wants that", () => {
    expect(hidden({})).toEqual([]);
    expect(hidden({ bleep: "keep", bleepList: [], bleeps: [] })).toEqual([]);
  });

  it("is what a list has, and a little around it", () => {
    expect(hidden({ bleep: "strong" })).toEqual([
      {
        ...{ start: expect.closeTo(0.95), end: expect.closeTo(1.45) },
        ...{ text: "fuck", of: [1, 1.4], around: 0.05, estimated: false },
      },
      {
        ...{ start: expect.closeTo(1.95), end: expect.closeTo(2.45) },
        ...{ text: "shit", of: [2, 2.4], around: 0.05, estimated: false },
      },
    ]);
    expect(texts({ bleep: "all" })).toEqual(["fuck", "shit", "damn"]);
    expect(texts({ bleepList: ["this", "good"] })).toEqual(["this", "good"]);
    expect(texts({ bleep: "strong" }, heard, { start: 1.5, end: 3 })).toEqual([
      "shit",
    ]);
  });

  it("has more around it where the time is only an estimate", () => {
    const [fuck, shit] = hidden({ bleep: "strong" }, written);
    expect(fuck).toMatchObject({ text: "fuck", around: 0.2, estimated: true });
    const [word] = clipWords(written, all).filter(
      ({ text }) => text === "fuck",
    );
    expect(fuck.of).toEqual([word.start, word.end]);
    expect(fuck.start).toBeCloseTo(word.start - 0.2);
    expect(fuck.end).toBeCloseTo(word.end + 0.2);
    expect(shit.text).toBe("shit");
  });

  it("goes by what was heard as well as by what captions say", () => {
    const say = (cue: string) =>
      texts({ bleep: "strong", cues: [caption(cue)] });
    // Somebody wrote it down in a nicer way, but it is still heard.
    expect(say("what the heck this stuff is damn good")).toEqual([
      "fuck",
      "shit",
    ]);
    // Somebody heard better than the speech model did.
    const words = spoken(TEXT.replace("fuck", "duck"));
    expect(
      hidden({ bleep: "strong" }, { cues: heard.cues, words }).map(
        ({ of }) => of,
      ),
    ).toEqual([
      [1, 1.4],
      [2, 2.4],
    ]);
    // A list can have what is said in a translation, but not when.
    expect(say("scheiße ist das alles hier verdammt gut")).toEqual([
      "fuck",
      "shit",
    ]);
  });

  it("knows a phrase from its first word to its last one", () => {
    const words = spoken("you son of a bitch");
    const [phrase, ...others] = hidden({ words, cues: [], bleep: "strong" });
    expect(others).toEqual([]);
    expect(phrase.text).toContain("bitch");
    expect(phrase.of[1]).toBeCloseTo(2.4);
    expect(texts({ words, cues: [], bleepList: ["son of"] })).toEqual([
      "son of",
    ]);
    // It is the same phrase for a clip that begins in the middle of it.
    expect(
      texts({ words, cues: [], bleepList: ["son of a"] }, heard, {
        start: 1.6,
        end: 5,
      }),
    ).toEqual(["son of a"]);
  });

  it("leaves out what somebody wants to be heard", () => {
    const off: Bleep = { id: "a", start: 1, end: 1.4, off: true };
    expect(texts({ bleep: "strong", bleeps: [off] })).toEqual(["shit"]);
    expect(texts({ bleeps: [off] })).toEqual([]);
  });

  it("has what somebody has chosen, with the edges that it was given", () => {
    const own: Bleep = { id: "a", start: 1.5, end: 1.9 };
    expect(hidden({ bleeps: [own] })).toEqual([
      {
        ...{ start: expect.closeTo(1.45), end: expect.closeTo(1.95), id: "a" },
        ...{ text: "this", of: [1.5, 1.9], around: 0.05, estimated: false },
      },
    ]);
    const moved: Bleep = { ...own, start: 1.2, end: 1.7, of: [1.5, 1.9] };
    expect(hidden({ bleeps: [moved] })).toEqual([
      {
        ...{ start: 1.2, end: 1.7, id: "a", text: "fuck this" },
        ...{ of: [1.5, 1.9], around: 0, estimated: false },
      },
    ]);
    // Nobody knows what is said there.
    const moment: Bleep = { id: "b", start: 30, end: 30.4, of: [30, 30.4] };
    expect(hidden({ bleeps: [moment] })).toMatchObject([
      { start: 30, end: 30.4, text: "", around: 0 },
    ]);
  });

  it("is somewhere in a sentence that has no spaces", () => {
    const cue = { id: "a", start: 10, end: 20, text: "今日はクソ暑いですね" };
    const [item] = hidden({ cues: [cue], bleep: "strong" }, { cues: [] });
    expect(item).toMatchObject({ text: "クソ", of: [13, 15] });
  });

  it("covers a word whose edges another transcript knows better", () => {
    const words = spoken(TEXT, 0.12);
    const own: Bleep = { id: "a", start: 1, end: 1.4 };
    const [item] = hidden({ words, bleeps: [own] });
    expect([item.start, item.end]).toEqual(near([0.95, 1.57]));
    expect(item.of).toEqual(near([1, 1.52]));
  });
});

describe("the words that are hidden", () => {
  it("are those that a list or somebody means", () => {
    const words = clipWords(heard, all);
    const which = (settings: Partial<Bleeped>) =>
      words
        .filter((word) => isHidden(word, hidden(settings)))
        .map(({ text }) => text);
    expect(which({ bleep: "strong" })).toEqual(["fuck", "shit"]);
    // The room around a word touches the one after it, but does not hide it.
    expect(which({ bleeps: [{ id: "a", start: 1.5, end: 1.9 }] })).toEqual([
      "this",
    ]);
    const short = { text: "a", start: 1.41, end: 1.47 };
    expect(isHidden(short, hidden({ bleep: "strong" }))).toBe(false);
    const long: Bleep = { id: "a", start: 1, end: 2.5, of: [1.5, 1.9] };
    expect(which({ bleeps: [long] })).toEqual(["fuck", "this", "shit"]);
    // What is hidden somewhere else was still said there.
    const away: Bleep = { id: "a", start: 3, end: 3.1, of: [1.5, 1.9] };
    expect(which({ bleeps: [away] })).toEqual(["this"]);
    // Where times are estimates, only the words that were chosen are.
    const guessed = hidden({ bleeps: [{ ...long, text: "this" }] }, written);
    expect(
      clipWords(written, all).filter((word) => isHidden(word, guessed)),
    ).toMatchObject([{ text: "this" }]);
  });
});

describe("what is left out of a finished clip", () => {
  const clip = (changes: Partial<ClipRange> = {}): ClipRange => ({
    ...{ start: 0.5, end: 3.9 },
    ...changes,
  });
  const cut = (start: number, end: number): Cut => ({
    ...{ kind: "manual", start, end },
  });
  const times = (of: ClipRange, settings: Partial<Bleeped> = {}) =>
    hiddenTimes({ ...heard, bleep: "strong", ...settings }, of);

  it("is told in seconds since the clip began", () => {
    expect(times(clip())).toEqual([near([0.45, 0.95]), near([1.45, 1.95])]);
    expect(times(clip({ cuts: [cut(1.5, 1.8)] }))).toEqual([
      near([0.45, 0.95]),
      near([1.15, 1.65]),
    ]);
  });

  it("is only what can be heard in it", () => {
    const inClip = (of: ClipRange) =>
      hiddenInClip({ ...heard, bleep: "strong" }, of).map(({ text }) => text);
    expect(inClip(clip())).toEqual(["fuck", "shit"]);
    expect(inClip(clip({ cuts: [cut(0.9, 1.5)] }))).toEqual(["shit"]);
    // What is around a word says nothing by itself.
    expect(inClip(clip({ cuts: [cut(0.99, 1.41)] }))).toEqual(["shit"]);
    expect(times(clip({ cuts: [cut(0.99, 1.41)] }))).toHaveLength(1);
    expect(inClip(clip({ start: 1.42 }))).toEqual(["shit"]);
    // A part of it could still be understood.
    expect(inClip(clip({ cuts: [cut(1.2, 1.5)] }))).toEqual(["fuck", "shit"]);
    expect(times(clip({ cuts: [cut(1.2, 1.5)] }))[0]).toEqual(
      near([0.45, 0.7]),
    );
    expect(times(clip({ start: 1.2 }))[0]).toEqual(near([0, 0.25]));
    // What is left before a cut has nothing to do with it.
    expect(times(clip({ cuts: [cut(0.6, 1.2)] }))[0]).toEqual(
      near([0.1, 0.35]),
    );
    // Nobody recognizes a word by its first hundredth of a second.
    expect(inClip(clip({ cuts: [cut(1.01, 1.5)] }))).toEqual(["shit"]);
    expect(times(clip({ end: 2.2 }))[1]).toEqual(near([1.45, 1.7]));
  });

  it("has no short breaks that would only stutter", () => {
    expect(times(clip(), { bleepList: ["this"] })).toEqual([
      near([0.45, 1.95]),
    ]);
    // One of them can be inside another one.
    const bleeps = [
      { id: "a", start: 1, end: 2.9 },
      { id: "b", start: 1.5, end: 1.9 },
    ];
    expect(times(clip(), { bleep: "keep", bleeps })).toEqual([
      near([0.45, 2.45]),
    ]);
    // A cut brings two of them together.
    expect(times(clip({ cuts: [cut(1.45, 1.9)] }))).toEqual([
      near([0.45, 1.5]),
    ]);
  });

  it("can be found better where pauses are known, if times are estimates", () => {
    const wants = (project: Bleeped, changes: Partial<Bleeped> = {}) =>
      wantsPauses({ ...project, bleep: "strong", ...changes }, clip());
    expect(wants(written)).toBe(true);
    expect(wants(written, { bleep: "keep" })).toBe(false);
    expect(wants(heard)).toBe(false);
    const waveform = { peaks: [], duration: 60 };
    expect(wants(written, { waveform })).toBe(true);
    const known = { ...waveform, quiet: [] };
    expect(wants(written, { waveform: known })).toBe(false);
  });

  it("is sure to cover its words at another tempo", () => {
    expect(times(clip({ speed: 2 }))).toEqual([
      near([0.225 - 0.045, 0.475 + 0.045]),
      near([0.725 - 0.045, 0.975 + 0.045]),
    ]);
    // It does not begin before the clip, or go on after it.
    expect(times(clip({ start: 1, end: 2.42, speed: 2 }))).toEqual([
      near([0, 0.225 + 0.045]),
      near([0.475 - 0.045, 0.71]),
    ]);
  });
});
