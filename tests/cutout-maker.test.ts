import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCutoutMaker } from "../src/lib/cutout-maker";
import type { Size } from "../src/lib/cutout-mask";
import type { PeopleSearch } from "../src/lib/people-search";
import {
  bitmap,
  stubCanvases,
  type Drawable,
  type Point,
} from "./helpers/small-canvas";

const SEARCH: Size = { width: 32, height: 24 };
const WALL: Point = [200, 180, 150, 255];
const SHIRT: Point = [40, 80, 150, 255];
/** Somebody from here to the right side, in a picture of this size. */
const picture = (from: number, { width, height }: Size = PICTURE) =>
  bitmap(width, height, (x) => (x / width > from ? SHIRT : WALL));
const PICTURE: Size = { width: 160, height: 120 };

/** What is seen at places of a row, from left to right. */
const row = (drawn: Drawable, y = drawn.height / 2) =>
  Array.from({ length: drawn.width }, (_, x) => drawn.pointAt(x, y));
const opacities = (drawn: Drawable) => row(drawn).map(([, , , a]) => a);

let share = 1;
const searchFor = vi.fn(async (): Promise<PeopleSearch> => ({
  size: SEARCH,
  find: ({ data }) =>
    Float32Array.from({ length: data.length / 4 }, (_, i) =>
      data[i * 4] < 100 ? share : 0,
    ),
}));
beforeEach(() => {
  share = 1;
  searchFor.mockClear();
  stubCanvases();
});
afterEach(() => void vi.unstubAllGlobals());

describe("cutting people out", () => {
  it("tells where they are, and leaves out what nobody needs", async () => {
    const cut = createCutoutMaker(searchFor);
    const parts = await cut(picture(0.5), { isNew: true });
    expect([parts.mask.width, parts.mask.height]).toEqual([160, 120]);
    const mask = opacities(parts.mask as never);
    expect(mask.slice(0, 79)).toEqual(new Array(79).fill(0));
    expect(mask.slice(81)).toEqual(new Array(79).fill(255));
    const { columns, rows, shares } = parts.people;
    expect([columns, rows]).toEqual([4, 3]);
    expect(shares.slice(0, 4)).toEqual([0, 0, 1, 1]);
    expect(parts.behind).toBeUndefined();
    expect(parts.rim).toBeUndefined();
  });

  it("blurs what is behind them, without them", async () => {
    const cut = createCutoutMaker(searchFor);
    const { behind, rim } = await cut(picture(0.5), {
      ...{ isNew: true, blur: 0.02 },
    });
    expect(rim).toBeUndefined();
    expect(behind!.width).toBeLessThanOrEqual(80);
    const [first, , , last] = [0, 1, 2, 3].map(
      (part) =>
        row(behind as never)[Math.round((behind!.width / 2) * (part / 3))],
    );
    for (const [r, g, b, a] of [first, last]) {
      expect(a).toBe(255);
      expect(Math.abs(r - WALL[0])).toBeLessThan(6);
      expect(Math.abs(g - WALL[1])).toBeLessThan(6);
      expect(Math.abs(b - WALL[2])).toBeLessThan(6);
    }
  });

  it("finds the colors that they have at their outline", async () => {
    const cut = createCutoutMaker(searchFor);
    const { rim } = await cut(picture(0.5), { isNew: true, rim: true });
    const points = row(rim as never);
    expect(points[0][3]).toBe(255);
    expect(points.at(-1)![3]).toBe(0);
    expect(points[points.length / 2].slice(0, 3)).toEqual(SHIRT.slice(0, 3));
  });

  it("needs little for a picture without anybody", async () => {
    const cut = createCutoutMaker(searchFor);
    await cut(picture(0.5), { isNew: true });
    const { mask, rim, behind, people } = await cut(picture(2), {
      ...{ isNew: false, rim: true },
    });
    expect(new Set(opacities(mask as never))).toEqual(new Set([0]));
    expect([rim, behind]).toEqual([undefined, undefined]);
    expect(people.shares.every((share) => !share)).toBe(true);
    // The room could still be meant to be blurred.
    const blurred = await cut(picture(2), { isNew: false, blur: 0.02 });
    expect(blurred.behind).toBeDefined();
  });

  it("is calm from one picture to the next, but not after a cut", async () => {
    const cut = createCutoutMaker(searchFor);
    const seen = async (isNew: boolean) => {
      const { people } = await cut(picture(0.5), { isNew });
      return people.shares[3] > 0;
    };
    // Something that was hardly there does not appear at once.
    share = 0.1;
    expect(await seen(true)).toBe(false);
    share = 0.6;
    expect(await seen(false)).toBe(false);
    share = 0.1;
    await seen(true);
    share = 0.6;
    expect(await seen(true)).toBe(true);
  });

  it("gets ready again for pictures of another size", async () => {
    const cut = createCutoutMaker(searchFor);
    share = 0.1;
    await cut(picture(0.5), { isNew: true });
    await cut(picture(0.5), { isNew: false });
    expect(searchFor).toHaveBeenCalledOnce();
    const tall = { width: 60, height: 100 };
    share = 0.6;
    const { mask, people } = await cut(picture(0.5, tall), { isNew: false });
    expect(searchFor).toHaveBeenLastCalledWith(tall);
    expect([mask.width, mask.height]).toEqual([60, 100]);
    // The picture before does not fit, whatever somebody says.
    expect(people.shares[3]).toBe(1);
  });
});
