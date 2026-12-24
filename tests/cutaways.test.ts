import { describe, expect, it } from "vitest";
import {
  beginAt,
  cutawaysIn,
  cutawayWord,
  dragCutaway,
  endAfter,
  filmTime,
  filmWith,
  longestStay,
  momentOf,
  nearestCutaways,
  newStay,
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
    expect(placeCutaways(clip, [], 39.8, 1, [5])).toEqual([
      { start: 35, end: 40 },
    ]);
  });

  it("gives each of them as long as it wants to stay", () => {
    expect(placeCutaways(clip, [], 12, 3, [5, 1.5])).toEqual([
      { start: 12, end: 17 },
      { start: 17, end: 18.5 },
      { start: 18.5, end: 21.5 },
    ]);
    // The last one ends with the clip.
    expect(placeCutaways(clip, [], 32, 3, [5, 5, 5])).toEqual([
      { start: 32, end: 37 },
      { start: 37, end: 40 },
    ]);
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

describe("a video among the pictures", () => {
  const film = { seconds: 10 };

  it("stays for as long as people want to look at it", () => {
    expect(newStay()).toBe(3);
    expect(newStay({ seconds: 4.2 })).toBe(4.2);
    expect(newStay({ seconds: 80 })).toBe(5);
    // It is seen as a whole, however short it is.
    expect(newStay({ seconds: 1.2 })).toBeCloseTo(3.6);
    expect(newStay({ seconds: 0.4 })).toBeCloseTo(3.2);
  });

  it("begins where it was told to, and starts over when it is over", () => {
    expect(filmTime({ start: 4 }, film, 5.5)).toBe(1.5);
    expect(filmTime({ start: 4 }, { ...film, from: 3 }, 5.5)).toBe(4.5);
    expect(filmTime({ start: 4 }, { ...film, from: 8 }, 5)).toBe(9);
    expect(filmTime({ start: 4 }, { ...film, from: 8 }, 7)).toBe(9);
    // It rests until its time has come.
    expect(filmTime({ start: 4 }, { ...film, from: 8 }, 2)).toBe(8);
    // Next to nothing is left of it.
    const last = filmTime({ start: 4 }, { ...film, from: 9.99 }, 5.55);
    expect(last).toBeGreaterThanOrEqual(9.99);
    expect(last).toBeLessThan(10.1);
  });

  it("plays on where something was cut, and as fast as it was recorded", () => {
    const at = (time: number, clip?: Parameters<typeof filmTime>[3]) =>
      filmTime({ start: 13 }, film, time, clip);
    expect(at(16)).toBe(3);
    expect(at(16, tightened)).toBe(2);
    expect(at(17, { ...clip, speed: 2 })).toBe(2);
    expect(at(17, { ...tightened, speed: 2 })).toBe(1.5);
    // Another clip has nothing to do with it.
    expect(at(17, { start: 60, end: 80, speed: 2 })).toBe(4);
    // Whoever only sees its end sees how it begins.
    expect(at(17, { start: 15, end: 40 })).toBe(2);
  });

  it("can begin at any moment that it has", () => {
    expect(filmWith({ ...film, from: 3 }, { from: 1.23456 })).toEqual({
      ...film,
      from: 1.235,
    });
    for (const from of [0, -2, 10, 99])
      expect(filmWith({ ...film, from: 3 }, { from })).toEqual(film);
  });

  it("keeps how loud it is, until nobody wants to hear it", () => {
    const loud = { ...film, from: 3, volume: 40 };
    expect(filmWith(loud, { from: 2 })).toEqual({ ...loud, from: 2 });
    expect(filmWith(loud, { from: 0 })).toEqual({ ...film, volume: 40 });
    expect(filmWith(loud, { volume: 75 })).toEqual({ ...loud, volume: 75 });
    expect(filmWith(loud, { volume: 0 })).toEqual({ ...film, from: 3 });
    // Another file is as loud as the one before, and begins at its beginning.
    expect(filmWith({ seconds: 2 }, { volume: loud.volume })).toEqual({
      ...{ seconds: 2, volume: 40 },
    });
    expect(filmWith(film, { volume: undefined })).toEqual(film);
    const item = { ...picture("a", 13, 20), film: loud };
    expect(beginAt(item, 14).film).toEqual({ ...loud, from: 4 });
  });

  it("shows the same as before when it begins later", () => {
    const item = { ...picture("a", 13, 20), film: { ...film, from: 1 } };
    for (const range of [undefined, tightened, { ...clip, speed: 1.5 }]) {
      const later = beginAt(item, 16.5, range);
      expect(later).toMatchObject({ start: 16.5, end: 20 });
      for (const time of [16.5, 18, 19.9])
        expect(filmTime(later, later.film!, time, range)).toBeCloseTo(
          filmTime(item, item.film, time, range),
          2,
        );
      const back = beginAt(later, 13, range);
      expect(back.film!.from).toBeCloseTo(1, 2);
    }
  });

  it("only loses what was seen of it in the clip", () => {
    const item = { ...picture("a", 5, 20), film: { ...film, from: 1 } };
    const at = (start: number, range = clip) => beginAt(item, start, range);
    // The clip begins at ten, and shows the video from its beginning on.
    expect(at(8).film).toEqual(item.film);
    expect(at(12).film).toEqual({ ...film, from: 3 });
    for (const later of [at(8), at(12)])
      expect(filmTime(later, later.film!, 15, clip)).toBe(
        filmTime(item, item.film, 15, clip),
      );
    // Another clip has nothing to do with it.
    expect(at(8, { start: 30, end: 40 }).film).toEqual({ ...film, from: 4 });
  });

  it("shows the same as before although it has started over by then", () => {
    const item = { ...picture("a", 13, 30), film: { ...film, from: 7 } };
    const later = beginAt(item, 21);
    // Three seconds are left of it, so it begins in its third round.
    expect(later.film).toEqual({ ...film, from: 9 });
    expect(filmTime(later, later.film!, 21)).toBeCloseTo(
      filmTime(item, item.film, 21),
    );
  });

  it("has nothing to show from before its beginning", () => {
    const item = { ...picture("a", 13, 20), film: { ...film, from: 1 } };
    expect(beginAt(item, 10)).toEqual({ ...item, start: 10, film });
  });

  it("is no matter for a picture", () => {
    expect(beginAt(picture("a", 13, 20), 15)).toEqual(picture("a", 15, 20));
  });

  it("is called what it is", () => {
    const [one, other] = [{}, { film }];
    expect(cutawayWord([one])).toBe("picture");
    expect(cutawayWord([other])).toBe("video");
    expect(cutawayWord([one, one])).toBe("pictures");
    expect(cutawayWord([other, other])).toBe("videos");
    expect(cutawayWord([one, other])).toBe("files");
    expect(cutawayWord([one, other], 1)).toBe("file");
    expect(cutawayWord([other], 2)).toBe("videos");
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
