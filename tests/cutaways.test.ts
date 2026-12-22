import { describe, expect, it } from "vitest";
import {
  cutawaysIn,
  dragCutaway,
  endAfter,
  longestStay,
  momentOf,
  nearestCutaways,
  placeCutaways,
  secondsOnScreen,
  SHORTEST_CUTAWAY,
  sortCutaways,
  startAt,
} from "@/lib/cutaways";
import type { Broll, Clip } from "@/lib/types";

const picture = (id: string, start: number, end: number): Broll => ({
  id,
  start,
  end,
  prompt: id,
});
const clip = { start: 10, end: 40 };
/** A shortened pause at 14 s, and a jump to another moment at 20 s. */
const tightened: Pick<Clip, "start" | "end" | "cuts"> = {
  ...clip,
  cuts: [
    { start: 14, end: 15, kind: "pause" },
    { start: 20, end: 30, kind: "manual" },
  ],
};

describe("where new pictures go", () => {
  it("lines them up from the playhead on", () => {
    expect(placeCutaways(clip, [], 12, 2)).toEqual([
      { start: 12, end: 15 },
      { start: 15, end: 18 },
    ]);
  });

  it("starts with the clip when the playhead is somewhere else", () => {
    for (const time of [0, 40, 55])
      expect(placeCutaways(clip, [], time, 1)[0].start).toBe(10);
  });

  it("goes around those that are there", () => {
    const taken = [picture("a", 13, 16), picture("b", 16.5, 20)];
    expect(placeCutaways(clip, taken, 11, 2)).toEqual([
      { start: 11, end: 13 },
      // Half a second between two pictures is too short for another one.
      { start: 20, end: 23 },
    ]);
  });

  it("never covers two moments with one picture, nor what was cut", () => {
    expect(placeCutaways(tightened, [], 18.5, 2)).toEqual([
      { start: 18.5, end: 20 },
      { start: 30, end: 33 },
    ]);
    // A shortened pause does not count for what people see.
    expect(placeCutaways(tightened, [], 13, 1)).toEqual([
      { start: 13, end: 17 },
    ]);
  });

  it("places as many as there is room for", () => {
    const short = { start: 0, end: 7 };
    expect(placeCutaways(short, [], 0, 9)).toHaveLength(3);
    expect(placeCutaways(short, [picture("a", 0, 7)], 0, 1)).toEqual([]);
    // None of somebody's files could be read.
    expect(placeCutaways(short, [], 0, 0)).toEqual([]);
  });

  it("still finds a place when the playhead rests at the end", () => {
    expect(placeCutaways(clip, [], 39.8, 1)).toEqual([{ start: 37, end: 40 }]);
  });
});

describe("how long a picture stays", () => {
  it("is what people see of it", () => {
    expect(secondsOnScreen(clip, { start: 12, end: 15 })).toBeCloseTo(3);
    expect(secondsOnScreen(tightened, { start: 13, end: 17 })).toBeCloseTo(3);
    expect(secondsOnScreen(clip, { start: 5, end: 12 })).toBeCloseTo(2);
    expect(secondsOnScreen(tightened, { start: 22, end: 28 })).toBe(0);
  });

  it("can be asked for in the same seconds", () => {
    for (const seconds of [0.5, 1, 2.5, 4]) {
      const range = { start: 13, end: endAfter(tightened, 13, seconds) };
      expect(secondsOnScreen(tightened, range)).toBeCloseTo(seconds);
    }
    expect(endAfter(tightened, 18, 60)).toBe(20);
    expect(endAfter(clip, 38, 60)).toBe(40);
  });

  it("ends before the next picture and the next moment", () => {
    const items = [picture("a", 12, 13), picture("b", 16, 18)];
    expect(longestStay(clip, items, "a", 15)).toBeCloseTo(4);
    expect(longestStay(clip, items, "b", 15)).toBeCloseTo(15);
    expect(longestStay(tightened, items, "b", 15)).toBeCloseTo(4);
    // Pictures may touch each other.
    const close = [picture("a", 12, 16), picture("b", 16, 18)];
    expect(longestStay(clip, close, "a", 15)).toBeCloseTo(4);
  });
});

describe("a picture in a faster clip", () => {
  const fast = { ...tightened, speed: 2 };
  it("covers more of the video in the same time", () => {
    expect(secondsOnScreen(fast, { start: 12, end: 16 })).toBe(1.5);
    expect(endAfter(fast, 12, 1.5)).toBe(16);
    expect(placeCutaways({ ...clip, speed: 2 }, [], 12, 2)).toEqual([
      { start: 12, end: 18 },
      { start: 18, end: 24 },
    ]);
    expect(placeCutaways({ ...clip, speed: 2 }, [], 39.8, 1)).toEqual([
      { start: 34, end: 40 },
    ]);
  });
  it("still ends before the next moment, and stays as long as it did", () => {
    expect(endAfter(fast, 18, 5)).toBe(20);
    expect(longestStay(fast, [picture("a", 18, 19)], "a", 10)).toBe(1);
    expect(startAt(fast, [picture("a", 12, 13)], "a", 31)).toEqual({
      start: 31,
      end: 32,
    });
  });
});

describe("dragging a picture on the timeline", () => {
  const items = [picture("a", 2, 5), picture("b", 8, 11), picture("c", 14, 16)];
  it("stops at its neighbours and at the ends of the video", () => {
    expect(dragCutaway(items, "b", "whole", 9, 60)).toEqual({
      start: 9,
      end: 12,
    });
    expect(dragCutaway(items, "b", "whole", 0, 60)).toEqual({
      start: 5,
      end: 8,
    });
    expect(dragCutaway(items, "b", "whole", 50, 60)).toEqual({
      start: 11,
      end: 14,
    });
    expect(dragCutaway(items, "a", "start", -4, 60)).toEqual({
      start: 0,
      end: 5,
    });
    expect(dragCutaway(items, "c", "end", 99, 60)).toEqual({
      start: 14,
      end: 60,
    });
  });

  it("never makes it too short to see", () => {
    expect(dragCutaway(items, "b", "start", 12, 60)).toEqual({
      start: 11 - SHORTEST_CUTAWAY,
      end: 11,
    });
    expect(dragCutaway(items, "b", "end", 0, 60)).toEqual({
      start: 8,
      end: 8 + SHORTEST_CUTAWAY,
    });
  });

  it("does not jump when it already overlaps another one", () => {
    const messy = [picture("a", 2, 9), picture("b", 8, 11)];
    expect(dragCutaway(messy, "b", "whole", 8, 60)).toEqual({
      start: 8,
      end: 11,
    });
  });
});

describe("starting a picture at the playhead", () => {
  const items = [picture("a", 12, 15), picture("b", 20, 23)];
  it("keeps how long it is seen", () => {
    expect(startAt(clip, items, "a", 30)).toEqual({ start: 30, end: 33 });
    expect(startAt(clip, items, "a", 13)).toEqual({ start: 13, end: 16 });
  });
  it("makes it shorter where the next one begins", () => {
    expect(startAt(clip, items, "a", 18)).toEqual({ start: 18, end: 20 });
  });
  it("does nothing on another picture or outside of the clip", () => {
    for (const time of [21, 5, 40, 19.8])
      expect(startAt(clip, items, "a", time)).toBeUndefined();
    expect(startAt(tightened, items, "a", 25)).toBeUndefined();
  });
});

describe("going to a picture", () => {
  const own = picture("a", 10, 13);
  it("shows it when it has faded in", () => {
    for (const time of [0, 10, 10.05, 12.95, 13, 40])
      expect(momentOf(own, time)).toBe(10.25);
    expect(momentOf(picture("short", 10, 10.3), 0)).toBeCloseTo(10.15);
  });
  it("stays where it can be seen already", () => {
    expect(momentOf(own, 11.7)).toBe(11.7);
  });
  it("stays in the clip", () => {
    expect(momentOf(own, 0, { start: 12, end: 20 })).toBe(12.25);
  });
});

describe("lists of pictures", () => {
  it("knows which belong to a clip", () => {
    const items = [
      picture("before", 5, 10),
      picture("opening", 9, 11),
      picture("inside", 20, 23),
      picture("after", 40, 42),
    ];
    expect(cutawaysIn(items, clip).map(({ id }) => id)).toEqual([
      "opening",
      "inside",
    ]);
    expect(cutawaysIn(undefined, clip)).toEqual([]);
  });

  it("prefers what comes next over what was there", () => {
    const items = Array.from({ length: 20 }, (_, index) =>
      picture(String(index), index * 10, index * 10 + 3),
    );
    const near = nearestCutaways(items, 101, 4).map(({ id }) => id);
    expect(near).toEqual(["10", "11", "12", "9"]);
    expect(nearestCutaways(items.slice(0, 3), 500, 4)).toHaveLength(3);
  });

  it("is sorted, and gone when it is empty", () => {
    const [a, b] = [picture("a", 9, 10), picture("b", 2, 3)];
    expect(sortCutaways([a, b])).toEqual([b, a]);
    expect(sortCutaways([])).toBeUndefined();
  });
});
