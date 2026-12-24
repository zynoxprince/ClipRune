import { describe, expect, it } from "vitest";
import {
  canSplit,
  duplicateClip,
  notThereYet,
  resizeClip,
  splitClip,
} from "../src/lib/clip-edits";
import { outputDuration } from "../src/lib/cuts";
import type { Clip, TextOverlay, Word } from "../src/lib/types";

const words: Word[] = [
  { text: "Um,", start: 1, end: 1.4 },
  { text: "one", start: 2, end: 2.4 },
  { text: "two", start: 2.5, end: 2.9 },
  { text: "uh", start: 6, end: 6.4 },
  { text: "three", start: 7, end: 7.4 },
];
const clip: Clip = {
  id: "a",
  title: "The story",
  start: 0,
  end: 8,
  score: 90,
  reason: "Strong",
  hook: "Listen",
  headline: "Wait for it",
  appearance: { accent: "#ff0000" },
};
const cuts = [
  { start: 1, end: 2, kind: "manual" as const },
  { start: 3.5, end: 5, kind: "manual" as const },
];

const text = (id: string, start: number, end: number): TextOverlay => ({
  ...{ id, start, end, text: id, x: 50, y: 30, size: 6 },
  ...{ style: "box", color: "accent" },
});

describe("notThereYet", () => {
  const at = (id: string, start: number, end: number): Clip => ({
    ...{ id, title: id, start, end },
  });
  it("leaves out clips that show the same moments", () => {
    const clips = [at("a", 0, 10), at("b", 20, 30)];
    const possible = [
      at("the same", 0.05, 9.95),
      at("begins earlier", 19, 30),
      at("ends later", 20, 30.2),
      at("new", 40, 50),
    ];
    expect(notThereYet(clips, possible).map(({ id }) => id)).toEqual([
      ...["begins earlier", "ends later", "new"],
    ]);
    expect(notThereYet([], possible)).toEqual(possible);
  });
});

describe("splitClip", () => {
  it("makes two clips that meet at the playhead", () => {
    const [first, second] = splitClip(clip, 3, { words }, "b")!;
    expect(first).toEqual({ ...clip, end: 3 });
    expect(second).toEqual({
      id: "b",
      title: "The story (part 2)",
      start: 3,
      end: 8,
      appearance: { accent: "#ff0000" },
    });
  });
  it("divides manual cuts, including one the split runs through", () => {
    const whole = { ...clip, cuts };
    const [first, second] = splitClip(whole, 4, { words }, "b")!;
    expect(first.cuts).toEqual([
      { start: 1, end: 2, kind: "manual" },
      { start: 3.5, end: 4, kind: "manual" },
    ]);
    expect(second.cuts).toEqual([{ start: 4, end: 5, kind: "manual" }]);
    expect(outputDuration(first) + outputDuration(second)).toBeCloseTo(
      outputDuration(whole),
    );
  });
  it("finds automatic cuts again for each half", () => {
    const tighten = { fillers: true, pauses: false, maxPause: 0.55 };
    const whole = resizeClip({ ...clip, tighten }, {}, { words });
    expect(whole.cuts).toHaveLength(2);
    const [first, second] = splitClip(whole, 4, { words }, "b")!;
    expect(first.cuts).toHaveLength(1);
    expect(second.cuts).toHaveLength(1);
    expect(second.cuts![0].start).toBeGreaterThan(4);
    expect(second.tighten).toEqual(tighten);
  });
  it("gives each half the texts that are seen in it", () => {
    const texts = [
      text("opening", 0, 2),
      text("whole", 0, 8),
      text("across", 3, 5),
      text("closing", 6, 8),
    ];
    const names = (part: Clip) => part.texts?.map(({ id }) => id);
    const [first, second] = splitClip({ ...clip, texts }, 4, { words }, "b")!;
    expect(names(first)).toEqual(["opening", "whole", "across"]);
    expect(names(second)).toEqual(["whole", "across", "closing"]);
    // They stay where they were, and none is there twice at the same time.
    expect(second.texts).toEqual(texts.slice(1));
    const [, bare] = splitClip(
      { ...clip, texts: texts.slice(0, 1) },
      4,
      { words },
      "b",
    )!;
    expect(bare.texts).toBeUndefined();
  });
  it("gives each half its texts in every language, but one title", () => {
    const texts = [text("early", 0, 2), text("over", 3, 5), text("late", 6, 8)];
    const translated: Clip["translated"] = {
      Spanish: {
        headline: "Espera",
        texts: { early: "Pronto", over: "Sobre", late: "Tarde" },
        post: { title: "Mira" },
      },
      German: { texts: { late: "Spät" } },
      French: { headline: "Attends" },
    };
    const split = (own: Clip) => splitClip(own, 4, {}, "b")!;
    const [first, second] = split({ ...clip, texts, translated });
    expect(first.translated).toEqual({
      Spanish: {
        headline: "Espera",
        texts: { early: "Pronto", over: "Sobre" },
        post: { title: "Mira" },
      },
      French: { headline: "Attends" },
    });
    expect(second.translated).toEqual({
      Spanish: { texts: { over: "Sobre", late: "Tarde" } },
      German: { texts: { late: "Spät" } },
    });
    for (const half of split({ ...clip, texts }))
      expect(half).not.toHaveProperty("translated");
  });
  it("gives each half the sounds that are heard in it", () => {
    const sounds = [1, 4, 7].map((time) => ({
      ...{ id: `${time}`, time, sound: "ding" as const },
    }));
    const halves = splitClip({ ...clip, sounds }, 4, { words }, "b")!;
    expect(halves.map(({ sounds }) => sounds)).toEqual([
      sounds.slice(0, 1),
      sounds.slice(1),
    ]);
    const some = { ...clip, sounds: sounds.slice(2) };
    const [first] = splitClip(some, 4, { words }, "b")!;
    expect(first.sounds).toBeUndefined();
    // A clip that gets longer again has what it had before.
    const short = resizeClip({ ...clip, sounds }, { end: 5 }, { words });
    expect(short.sounds).toEqual(sounds);
  });
  it("refuses to leave a sliver behind", () => {
    expect(canSplit(clip, 0.1)).toBe(false);
    expect(splitClip(clip, 0.1, { words }, "b")).toBeNull();
    expect(splitClip(clip, 7.95, { words }, "b")).toBeNull();
    expect(splitClip(clip, 12, { words }, "b")).toBeNull();
  });
});

describe("clips where two videos of a source meet", () => {
  const parts = [
    { name: "a.mp4", start: 0 },
    { name: "b.mp4", start: 5 },
  ];

  it("end before the next one is seen, and start with it", () => {
    const [first, second] = splitClip(clip, 5, { words, parts }, "b")!;
    expect([first.start, first.end]).toEqual([0, 4.999]);
    expect([second.start, second.end]).toEqual([5, 8]);
    const plain = splitClip(clip, 5, { words }, "b")!;
    expect(plain.map(({ start, end }) => [start, end])).toEqual([
      [0, 5],
      [5, 8],
    ]);
  });

  it("keep to their side when an edge is moved to that moment", () => {
    const edges = (changes: Partial<Clip>) => {
      const { start, end } = resizeClip(clip, changes, { words, parts });
      return [start, end];
    };
    expect(edges({ end: 5 })).toEqual([0, 4.999]);
    expect(edges({ start: 5 })).toEqual([5, 8]);
    // Anywhere else, people may well want a bit of both.
    expect(edges({ end: 5.2 })).toEqual([0, 5.2]);
    expect(edges({ start: 4.8 })).toEqual([4.8, 8]);
  });
});

describe("resizeClip", () => {
  it("leaves manual cuts alone and refreshes automatic ones", () => {
    expect(resizeClip({ ...clip, cuts }, { end: 6 }, { words }).cuts).toEqual(
      cuts,
    );
    const tight = resizeClip(
      { ...clip, tighten: { fillers: true, pauses: false, maxPause: 0.55 } },
      { end: 3 },
      { words },
    );
    expect(tight.cuts).toHaveLength(1);
  });
  it("takes the texts along that open or close the clip", () => {
    const texts = [
      text("opening", 0, 2),
      text("middle", 3, 4),
      text("closing", 6, 8),
    ];
    const next = resizeClip(
      { ...clip, texts },
      { start: 1, end: 7 },
      { words },
    );
    expect(next.texts!.map(({ start, end }) => [start, end])).toEqual([
      [1, 3],
      [3, 4],
      [5, 7],
    ]);
  });
});

it("duplicates everything except the identity", () => {
  expect(duplicateClip({ ...clip, cuts }, "b")).toEqual({
    ...clip,
    cuts,
    id: "b",
    title: "The story copy",
  });
  expect(
    duplicateClip({ ...clip, title: "x".repeat(300) }, "b").title,
  ).toHaveLength(300);
});
