import { describe, expect, it } from "vitest";
import { chapterTexts } from "../src/lib/chapter-texts";
import { outputTimeAt } from "../src/lib/cuts";
import { secondsOnScreen } from "../src/lib/cutaways";
import { projectSchema } from "../src/lib/project-schema";
import { TEXT_LOOKS } from "../src/lib/text-overlays";
import {
  createProject,
  type Clip,
  type Project,
  type TextOverlay,
} from "../src/lib/types";
import { textIn } from "./helpers/texts";

const chapters = (...rows: [time: number, title: string][]) =>
  rows.map(([time, title]) => ({ id: title, time, title }));
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 600, "talk.mp4", 1920, 1080),
  chapters: chapters(
    [0, "Intro"],
    [60, "Pricing"],
    [200, "Hiring the first ten people"],
    [500, "Outro"],
  ),
  ...changes,
});
const clip = (changes: Partial<Clip> = {}): Clip => ({
  id: "clip",
  title: "A clip",
  start: 0,
  end: 600,
  ...changes,
});
const make = (project: Project, clip: Clip, like?: TextOverlay) => {
  let count = 0;
  return chapterTexts(project, clip, () => `text-${++count}`, like);
};
/** What they say and when, as people see it: "60–63 Pricing". */
const short = (clip: Clip, texts: readonly TextOverlay[]) =>
  texts.map(({ text, start, end }) => {
    const [from, to] = [start, end].map((time) =>
      Number(outputTimeAt(clip, time).toFixed(2)),
    );
    return `${from}–${to} ${text}`;
  });

describe("the titles of chapters on the picture", () => {
  it("are there when each of them begins, long enough to read them", () => {
    const all = clip();
    expect(short(all, make(project(), all))).toEqual([
      // Nobody has to read that something begins or ends.
      "60–63 Pricing",
      "200–203 Hiring the first ten people",
    ]);
    const long = project({
      chapters: chapters(
        [0, "What we would do in another way if we began again today"],
        [60, "word ".repeat(30)],
      ),
    });
    expect(short(all, make(long, all))).toEqual([
      "0–4.8 What we would do in another way if we began again today",
      `60–66 ${"word ".repeat(30).trim()}`,
    ]);
  });

  it("begin with the clip if its first chapter runs already", () => {
    const later = clip({ start: 100, end: 300 });
    expect(short(later, make(project(), later))).toEqual([
      "0–3 Pricing",
      "100–103 Hiring the first ten people",
    ]);
  });

  it("go by what is seen of a clip", () => {
    const tight = clip({
      speed: 1.5,
      cuts: [
        { kind: "manual", start: 0, end: 20 },
        { kind: "pause", start: 61, end: 62 },
        { kind: "manual", start: 150, end: 210 },
      ],
    });
    const texts = make(project(), tight);
    expect(texts.map(({ start }) => start)).toEqual([60, 210]);
    for (const text of texts)
      expect(secondsOnScreen(tight, text)).toBeCloseTo(3);
  });

  it("stay where a reel jumps to another moment of a chapter", () => {
    const reel = clip({
      cuts: [
        { kind: "manual", start: 60.5, end: 100 },
        { kind: "manual", start: 100.5, end: 150 },
        { kind: "manual", start: 170, end: 600 },
      ],
    });
    const texts = make(project(), reel);
    expect(texts.map(({ start, end }) => [start, end])).toEqual([[60, 152]]);
    expect(secondsOnScreen(reel, texts[0])).toBeCloseTo(3);
  });

  it("are gone when the next one begins, or the clip ends", () => {
    const quick = project({
      duration: 6,
      chapters: chapters([0, "One"], [2, "Two"], [4.5, "Three"]),
    });
    const all = clip({ end: 6 });
    expect(short(all, make(quick, all))).toEqual([
      "0–2 One",
      "2–4.5 Two",
      "4.5–6 Three",
    ]);
  });

  it("look alike, and like the texts that are there", () => {
    const all = clip();
    const looks = make(project(), all).map(({ x, y, ...rest }) => ({
      place: [x, y],
      ...rest,
    }));
    expect(looks[0]).toMatchObject({ ...TEXT_LOOKS[0].look, size: 6 });
    // Faces are further down.
    expect(looks[0].place).toEqual([50, 18]);
    expect(looks[1]).toEqual({
      ...looks[0],
      ...{ id: "text-2", start: 200, end: 203 },
      text: "Hiring the first ten people",
    });
    const like = textIn("mine", "Look here", { x: 30, y: 20, color: "accent" });
    for (const text of make(project(), all, like))
      expect(text).toMatchObject({ x: 30, y: 20, color: "accent" });
    // A title is up there already.
    const [below] = make(project(), clip({ headline: "Read this" }));
    expect(below.y).toBeGreaterThan(25);
    // If one of them has to give way, the others go there with it.
    const there = [textIn("there", "Look here", { y: 18, start: 55, end: 90 })];
    const [first, second] = make(project(), clip({ texts: there }));
    expect(first.y).toBeGreaterThan(25);
    expect(second.y).toBe(first.y);
  });

  it("are not written a second time", () => {
    const all = clip();
    const once = make(project(), all);
    expect(make(project(), { ...all, texts: once })).toEqual([]);
    // One that says the same somewhere else is about something else, and so is
    // one that says something else at the same time.
    for (const other of [
      { ...once[0], start: 300, end: 303 },
      { ...once[0], start: 10, end: 13 },
      { ...once[0], text: "Look here" },
    ]) {
      const texts = [other, once[1]];
      expect(short(all, make(project(), { ...all, texts }))).toEqual([
        "60–63 Pricing",
      ]);
    }
  });

  it("are left out where a chapter has none, or nothing of it is seen", () => {
    const bare = project({
      chapters: chapters([0, "Hello"], [60, "  "], [200, "Hiring"]),
    });
    const without = clip({
      cuts: [{ kind: "manual", start: 200, end: 600 }],
    });
    expect(short(without, make(bare, without))).toEqual(["0–3 Hello"]);
    expect(make(project({ chapters: undefined }), clip())).toEqual([]);
  });

  it("are ones that a project can be saved with", () => {
    const long = project({
      chapters: chapters([0, "a".repeat(200)], [60, "Pricing"]),
    });
    const texts = make(long, clip());
    expect(texts).toHaveLength(2);
    expect(
      projectSchema.safeParse({ ...long, clips: [clip({ texts })] }).error,
    ).toBeUndefined();
  });
});
