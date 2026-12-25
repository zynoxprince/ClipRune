import { describe, expect, it } from "vitest";
import { captionSpan } from "../src/lib/caption-render";
import { outputDuration } from "../src/lib/cuts";
import { secondsOnScreen } from "../src/lib/cutaways";
import { demoProject } from "../src/lib/demo";
import { headlineSpan } from "../src/lib/overlay-render";
import { projectSchema } from "../src/lib/project-schema";
import {
  bigBehind,
  copyToClips,
  dragText,
  followEdges,
  isWhole,
  largestSize,
  lookOf,
  momentOfText,
  newText,
  NEW_TEXT,
  rowsOf,
  sortTexts,
  STICKERS,
  TEXT_LOOKS,
  TEXT_SIZE,
  textFrom,
  visibleTexts,
  withLook,
} from "../src/lib/text-overlays";
import { isSticker } from "../src/lib/text-render";
import type { Clip, Project, TextOverlay } from "../src/lib/types";

const text = (changes: Partial<TextOverlay> = {}): TextOverlay => ({
  id: "text",
  start: 12,
  end: 15,
  text: "Wait for it",
  x: 50,
  y: 30,
  size: 6,
  style: "box",
  color: "#ffffff",
  ...changes,
});
const clip = (changes: Partial<Clip> = {}): Clip => ({
  id: "clip",
  title: "A clip",
  start: 10,
  end: 30,
  ...changes,
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...demoProject(),
  captionStyle: "clean",
  captionPosition: 76,
  ...changes,
});
const times = (item?: { start: number; end: number }) =>
  item && [item.start, item.end];

describe("a new text", () => {
  const add = (
    time: number,
    onto: Clip = clip(),
    more: Partial<Parameters<typeof newText>[3]> = {},
  ) => newText(project(), onto, time, { id: "new", ...more });

  it("starts at the playhead and stays for a few seconds", () => {
    expect(add(14)).toMatchObject({ start: 14, end: 17, text: NEW_TEXT });
    // Outside of the clip nobody would see it.
    expect(times(add(3))).toEqual([10, 13]);
    // At the very end, the last seconds have to do.
    expect(times(add(30))).toEqual([27, 30]);
    expect(times(add(29))).toEqual([29, 30]);
  });
  it("stays as long in a clip that plays faster", () => {
    const fast = clip({ speed: 2 });
    expect(secondsOnScreen(fast, add(14, fast))).toBeCloseTo(3);
  });
  it("looks like the others, but does not say the same", () => {
    const like = text({ style: "outline", font: "anton", y: 62, size: 9 });
    const next = add(20, clip({ texts: [like] }), { like });
    expect(next).toMatchObject({
      ...{ id: "new", text: NEW_TEXT, start: 20, end: 23 },
      ...{ style: "outline", font: "anton", y: 62, size: 9 },
    });
  });
  it("is in front, although others are behind people", () => {
    const like = text({ behind: true });
    const next = add(20, clip({ texts: [like] }), { like });
    expect(next.behind).toBeUndefined();
    expect(
      projectSchema.shape.clips.element.parse(clip({ texts: [like, next] }))
        .texts,
    ).toEqual([like, next]);
  });
  it("can be big letters behind people", () => {
    const item = bigBehind(add(12, clip(), { text: "Quit it" }));
    expect(item).toMatchObject({ behind: true, text: "Quit it", start: 12 });
    expect(item.size).toBeGreaterThan(12);
    expect(item.size).toBeLessThanOrEqual(largestSize(item.text));
    // They are where heads are, and not where captions are.
    expect(item.y).toBeLessThan(40);
  });
  it("covers neither captions nor a title nor other words", () => {
    for (const captionPosition of [30, 44, 76])
      for (const headline of [undefined, "Read this first"]) {
        const styled = project({ captionPosition });
        const taken: [number, number][] = [captionSpan(styled)!];
        if (headline) taken.push(headlineSpan(styled));
        let onto = clip({ headline });
        for (let count = 0; count < 3; count++) {
          const item = newText(styled, onto, 14, { id: `${count}` });
          const reach = (item.size * 1.38 * 9) / 16 / 2;
          const place: [number, number] = [item.y - reach, item.y + reach];
          for (const [from, to] of taken)
            expect(
              place[1] <= from || place[0] >= to,
              `${place} and ${from}–${to}`,
            ).toBe(true);
          taken.push(place);
          onto = { ...onto, texts: [...(onto.texts ?? []), item] };
        }
      }
  });
  it("can be an emoji beside another one", () => {
    let onto = clip();
    const places = new Set<string>();
    for (const [index, emoji] of STICKERS.entries()) {
      const item = newText(project(), onto, 14, {
        id: `${index}`,
        text: emoji,
      });
      expect(item).toMatchObject({ text: emoji, size: 20, style: "shadow" });
      if (index < 6) places.add(`${item.x} ${item.y}`);
      onto = { ...onto, texts: [...(onto.texts ?? []), item] };
    }
    expect(places.size).toBe(6);
  });
  it("is one that a project can be saved with", () => {
    const texts = [
      add(12),
      add(12, clip(), { id: "2", text: "🔥" }),
      ...TEXT_LOOKS.map(({ id, look }) => withLook({ ...add(12), id }, look)),
    ];
    const saved = projectSchema.parse({
      ...project(),
      clips: [clip({ texts })],
    });
    expect(saved.clips[0].texts).toEqual(texts);
  });
});

describe("looks", () => {
  it("leave nothing of the one before", () => {
    let item = text({ align: "left", x: 20 });
    for (const option of [...TEXT_LOOKS, ...TEXT_LOOKS.toReversed()]) {
      item = withLook(item, option.look);
      expect(lookOf(item)).toBe(option);
      expect(item).toMatchObject({ align: "left", x: 20, size: 6 });
    }
    expect(lookOf({ ...item, color: "#123456" })).toBeUndefined();
    expect(lookOf({ ...item, angle: 12 })).toBeUndefined();
  });
});

it("lets emoji be bigger than words, and offers only emoji", () => {
  expect(largestSize("Hello")).toBe(TEXT_SIZE.max);
  expect(largestSize("🔥")).toBe(TEXT_SIZE.sticker);
  expect(STICKERS.every(isSticker)).toBe(true);
});

describe("texts when their clip gets other edges", () => {
  const before = clip();
  const move = (item: TextOverlay, changes: Partial<Clip>) =>
    times(followEdges([item], before, { ...before, ...changes })![0]);

  it("stay for the whole clip", () => {
    const whole = text({ start: 10, end: 30 });
    expect(move(whole, { start: 5 })).toEqual([5, 30]);
    expect(move(whole, { start: 14, end: 22 })).toEqual([14, 22]);
    const wider = text({ start: 2, end: 40 });
    expect(move(wider, { start: 0, end: 50 })).toEqual([0, 50]);
  });
  it("go on opening or closing it", () => {
    const opening = text({ start: 10, end: 13 });
    expect(move(opening, { start: 16 })).toEqual([16, 19]);
    expect(move(opening, { start: 2 })).toEqual([2, 5]);
    expect(move(opening, { end: 20 })).toEqual([10, 13]);
    const closing = text({ start: 27, end: 30 });
    expect(move(closing, { end: 20 })).toEqual([17, 20]);
    expect(move(closing, { start: 5 })).toEqual([27, 30]);
    // A slider for seconds cannot always hit the very end.
    expect(move(text({ start: 27, end: 29.95 }), { end: 20 })![1]).toBe(20);
  });
  it("are as long as before for whoever watches", () => {
    const cuts = [{ start: 17, end: 19, kind: "manual" as const }];
    const after = { ...before, start: 16, cuts };
    const [moved] = followEdges([text({ start: 10, end: 13 })], before, after)!;
    expect(times(moved)).toEqual([16, 21]);
    expect(secondsOnScreen(after, moved)).toBeCloseTo(3);
  });
  it("belong to the video everywhere else", () => {
    const middle = text({ start: 14, end: 17 });
    expect(move(middle, { start: 12, end: 40 })).toEqual([14, 17]);
    // Even one that began before the clip did.
    expect(move(text({ start: 5, end: 14 }), { start: 8 })).toEqual([5, 14]);
  });
  it("are not touched when nothing moves", () => {
    const texts = [text()];
    expect(followEdges(texts, before, { ...before, speed: 2 })).toBe(texts);
    expect(followEdges(undefined, before, clip({ end: 9 }))).toBeUndefined();
  });
});

describe("dragging a text on the timeline", () => {
  const item = text({ start: 12, end: 15 });
  it("moves it, or one of its edges, within the clip", () => {
    expect(times(dragText(item, "whole", 20, clip()))).toEqual([20, 23]);
    expect(times(dragText(item, "whole", 2, clip()))).toEqual([10, 13]);
    expect(times(dragText(item, "whole", 29, clip()))).toEqual([27, 30]);
    expect(times(dragText(item, "start", 11, clip()))).toEqual([11, 15]);
    expect(times(dragText(item, "start", 1, clip()))).toEqual([10, 15]);
    expect(times(dragText(item, "end", 44, clip()))).toEqual([12, 30]);
  });
  it("leaves enough of it to read", () => {
    expect(times(dragText(item, "start", 20, clip()))).toEqual([14.5, 15]);
    expect(times(dragText(item, "end", 2, clip()))).toEqual([12, 12.5]);
    const fast = clip({ speed: 2 });
    expect(times(dragText(item, "end", 2, fast))).toEqual([12, 13]);
    // One that is shorter already does not get longer by itself.
    const short = text({ start: 12, end: 12.2 });
    expect(times(dragText(short, "end", 2, clip()))).toEqual([12, 12.2]);
  });
  it("only counts what can be seen of it", () => {
    const early = text({ start: 4, end: 14 });
    expect(times(dragText(early, "whole", 12, clip()))).toEqual([12, 16]);
    expect(times(dragText(early, "end", 18, clip()))).toEqual([4, 18]);
    expect(times(dragText(early, "start", 11, clip()))).toEqual([11, 14]);
  });
});

describe("one text for every clip", () => {
  let count = 0;
  const copy = (item: TextOverlay, clips: Clip[], most = 100) =>
    copyToClips(item, clips[0], clips, most, () => `copy${count++}`);

  it("comes as long after the beginning, or before the end", () => {
    const clips = [clip(), clip({ id: "b", start: 100, end: 110 })];
    const early = copy(text({ start: 11, end: 14 }), clips);
    expect(early.count).toBe(1);
    expect(early.clips[1].texts!.map(times)).toEqual([[101, 104]]);
    const late = copy(text({ start: 26, end: 29 }), clips);
    expect(late.clips[1].texts!.map(times)).toEqual([[106, 109]]);
    const whole = copy(text({ start: 10, end: 30 }), clips);
    expect(whole.clips[1].texts!.map(times)).toEqual([[100, 110]]);
    // It is a text of its own, and looks the same.
    const [other] = early.clips[1].texts!;
    expect(other.id).not.toBe("text");
    expect({ ...other, id: "text", start: 11, end: 14 }).toEqual(
      text({ start: 11, end: 14 }),
    );
    expect(early.clips[0]).toBe(clips[0]);
  });
  it("counts seconds as they are watched", () => {
    const cuts = [{ start: 101, end: 105, kind: "manual" as const }];
    const clips = [
      clip({ speed: 2 }),
      clip({ id: "b", start: 100, end: 130, cuts }),
    ];
    const { clips: next } = copy(text({ start: 14, end: 18 }), clips);
    const [other] = next[1].texts!;
    expect(times(other)).toEqual([106, 108]);
    expect(secondsOnScreen(next[1], other)).toBeCloseTo(2);
  });
  it("says the same there in every language", () => {
    const from = clip({
      texts: [text()],
      translated: { Spanish: { texts: { text: "Espera" }, headline: "No" } },
    });
    const { clips: next } = copyToClips(
      ...([
        from.texts![0],
        from,
        [from, clip({ id: "b" })],
        100,
        () => "copy",
      ] as const),
    );
    expect(next[1].translated).toEqual({
      Spanish: { texts: { copy: "Espera" } },
    });
    expect(next[0]).toBe(from);
  });
  it("goes by what texts say, also where only one language has words", () => {
    const only = (id: string, words: string): Clip =>
      clip({
        id,
        texts: [text({ id: `${id}-text`, text: "" })],
        translated: { Spanish: { texts: { [`${id}-text`]: words } } },
      });
    const from = only("a", "Espera");
    const clips = [from, only("has", " Espera"), only("other", "Mira")];
    const { clips: next, count } = copyToClips(
      ...([from.texts![0], from, clips, 100, () => "copy"] as const),
    );
    expect(count).toBe(1);
    expect(next[1]).toBe(clips[1]);
    expect(next[2].texts).toHaveLength(2);
    expect(next[2].translated).toEqual({
      Spanish: { texts: { "other-text": "Mira", copy: "Espera" } },
    });
  });
  it("leaves clips alone that have it, are too short or are full", () => {
    const clips = [
      clip(),
      clip({
        id: "has",
        start: 40,
        end: 60,
        texts: [text({ text: " Wait for it " })],
      }),
      clip({ id: "short", start: 40, end: 41 }),
      clip({ id: "full", start: 40, end: 60, texts: [text({ text: "A" })] }),
      clip({ id: "free", start: 40, end: 60 }),
    ];
    const { clips: next, count } = copy(text(), clips, 1);
    expect(count).toBe(1);
    expect(next.slice(0, 4)).toEqual(clips.slice(0, 4));
    expect(next[4].texts).toHaveLength(1);
    expect(outputDuration(next[4])).toBe(20);
  });
});

describe("texts of a clip", () => {
  it("are those that somebody gets to see, in their order", () => {
    const texts = sortTexts([
      text({ id: "late", start: 28, end: 40 }),
      text({ id: "gone", start: 40, end: 44 }),
      text({ id: "early", start: 4, end: 11 }),
      text({ id: "cut", start: 20, end: 21 }),
    ]);
    const cuts = [{ start: 19, end: 22, kind: "manual" as const }];
    expect(visibleTexts(clip({ texts, cuts })).map(({ id }) => id)).toEqual([
      "early",
      "late",
    ]);
    expect(visibleTexts(clip())).toEqual([]);
    expect(sortTexts([])).toBeUndefined();
  });
  it("can be shown at a moment when they are there", () => {
    expect(momentOfText(text(), 13, clip())).toBe(13);
    expect(momentOfText(text(), 20, clip())).toBe(12);
    expect(momentOfText(text({ start: 2 }), 20, clip())).toBe(10);
    // Not in the middle of what was cut out.
    const cuts = [{ start: 11, end: 13, kind: "manual" as const }];
    expect(momentOfText(text(), 20, clip({ cuts }))).toBe(13);
  });
  it("can start at the playhead, as long as before", () => {
    expect(textFrom(clip(), text(), 20)).toEqual({ start: 20, end: 23 });
    expect(textFrom(clip(), text(), 29)).toEqual({ start: 29, end: 30 });
    expect(textFrom(clip(), text(), 40)).toBeUndefined();
  });
  it("know when they are there for all of it", () => {
    expect(isWhole(text({ start: 10, end: 30 }), clip())).toBe(true);
    expect(isWhole(text({ start: 1, end: 99 }), clip())).toBe(true);
    expect(isWhole(text({ start: 11, end: 30 }), clip())).toBe(false);
  });
  it("share a row on the timeline only one after another", () => {
    const { rows, count } = rowsOf([
      text({ id: "c", start: 15, end: 20 }),
      text({ id: "a", start: 10, end: 15 }),
      text({ id: "b", start: 12, end: 17 }),
      text({ id: "d", start: 17, end: 30 }),
    ]);
    expect(Object.fromEntries(rows)).toEqual({ a: 0, b: 1, c: 0, d: 1 });
    expect(count).toBe(2);
    expect(rowsOf([]).count).toBe(0);
  });
});
