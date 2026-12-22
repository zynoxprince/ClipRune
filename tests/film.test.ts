import { describe, expect, it } from "vitest";
import {
  closestStill,
  coarseFirst,
  filmPictures,
  filmStep,
  fillingPart,
} from "../src/lib/film";
import { clampView, zoomView } from "../src/lib/timeline";

const WIDE = 16 / 9;

describe("pictures along the timeline", () => {
  it("are about as wide as the video is, at every zoom", () => {
    for (const ratio of [WIDE, 4 / 3, 9 / 16, 32 / 9])
      for (const seconds of [4, 9, 50, 777, 3600, 14_400])
        for (const width of [335, 1174, 3700]) {
          const step = filmStep({ start: 0, end: seconds }, width, ratio);
          const drawn = (step / seconds) * width;
          const natural = Math.max(40, 30 * ratio);
          expect(drawn / natural).toBeGreaterThan(0.7);
          expect(drawn / natural).toBeLessThan(1.42);
        }
  });

  it("stay where they are when somebody scrolls or zooms", () => {
    const duration = 600;
    const view = { start: 100, end: 160 };
    const step = filmStep(view, 1174, WIDE);
    const before = filmPictures(view, step);
    const scrolled = clampView({ start: 113.7, end: 173.7 }, duration);
    const after = filmPictures(scrolled, step);
    const shared = before.filter(({ start }) => start >= 113.7);
    expect(shared.length).toBeGreaterThan(10);
    for (const picture of shared) expect(after).toContainEqual(picture);

    // Twice as close, every other picture is there already.
    const closer = zoomView(view, 2, 130, duration);
    const halved = filmStep(closer, 1174, WIDE);
    expect(halved).toBe(step / 2);
    const known = new Set(before.map(({ time }) => time));
    const fresh = filmPictures(closer, halved);
    expect(fresh.filter(({ time }) => known.has(time)).length).toBeGreaterThan(
      fresh.length / 2 - 1,
    );
  });

  it("cover the view without a gap, and nothing beyond the end", () => {
    const pictures = filmPictures({ start: 7.3, end: 12.1 }, 0.5);
    expect(pictures[0].start).toBeLessThanOrEqual(7.3);
    expect(pictures.at(-1)!.start).toBeLessThan(12.1);
    expect(pictures.at(-1)!.start + 0.5).toBeGreaterThanOrEqual(12.1);
    pictures.forEach(({ start, time }, index) => {
      expect(time).toBe(start);
      if (index) expect(start - pictures[index - 1].start).toBe(0.5);
    });
  });

  it("skip the black start that many videos have", () => {
    expect(filmPictures({ start: 0, end: 60 }, 4)[0]).toEqual({
      start: 0,
      time: 0.5,
    });
    expect(filmPictures({ start: 0, end: 4 }, 0.25)[0].time).toBe(0.125);
  });

  it("give an overview before they get dense", () => {
    const pictures = filmPictures({ start: 4, end: 20 }, 2);
    const order = coarseFirst(pictures, 2).map(({ start }) => start);
    expect(order).toEqual([8, 16, 4, 12, 6, 10, 14, 18]);
    expect(coarseFirst([], 2)).toEqual([]);
  });
});

describe("what stands in for a picture", () => {
  it("is the closest one that could be read", () => {
    const stills = new Map<number, string | null>([
      [0.5, "start"],
      [8, "eight"],
      [9.5, null],
      [16, "sixteen"],
    ]);
    expect(closestStill(stills, 0)).toBe("start");
    expect(closestStill(stills, 9.4)).toBe("eight");
    expect(closestStill(stills, 900)).toBe("sixteen");
    expect(closestStill(new Map([[1, null]]), 1)).toBeUndefined();
    expect(closestStill(new Map(), 1)).toBeUndefined();
  });
});

describe("the part of a picture that is shown", () => {
  const box = { width: 40, height: 30 };
  it("has the shape of its box and stays inside the picture", () => {
    for (const picture of [
      { width: 240, height: 135 },
      { width: 135, height: 240 },
      { width: 160, height: 120 },
      { width: 20, height: 11 },
    ]) {
      const part = fillingPart(picture, box);
      expect(part.width / part.height).toBeCloseTo(4 / 3);
      expect(part.x).toBeGreaterThanOrEqual(0);
      expect(part.y).toBeGreaterThanOrEqual(0);
      expect(part.x + part.width).toBeLessThanOrEqual(picture.width + 1e-9);
      expect(part.y + part.height).toBeLessThanOrEqual(picture.height + 1e-9);
    }
  });
  it("has the head of somebody who filmed themselves", () => {
    const { y, height } = fillingPart({ width: 135, height: 240 }, box);
    // Heads are around a third of the height.
    expect(y).toBeLessThan(240 * 0.25);
    expect(y + height).toBeGreaterThan(240 * 0.45);
  });
});
