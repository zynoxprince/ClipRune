import { describe, expect, it } from "vitest";
import {
  softBackground,
  softPeople,
  type SmallPicture,
} from "../src/lib/cutout-blur";

const SIZE = { width: 120, height: 80 };
type Color = readonly [number, number, number];
const GREEN: Color = [20, 200, 40];
const RED: Color = [220, 30, 30];
const mixOf = (one: Color, two: Color, share: number) =>
  one.map((value, i) => value * (1 - share) + two[i] * share);

/** Somebody in red in front of something green, with a soft outline. */
function scene(opacityAt: (x: number, y: number) => number, behind = GREEN) {
  const picture = new Uint8ClampedArray(SIZE.width * SIZE.height * 4);
  const mask = new Uint8ClampedArray(picture.length);
  for (let y = 0, at = 0; y < SIZE.height; y++)
    for (let x = 0; x < SIZE.width; x++, at += 4) {
      const opacity = opacityAt(x, y);
      picture.set([...mixOf(behind, RED, opacity), 255], at);
      mask[at + 3] = 255 * opacity;
    }
  return { picture, mask };
}
/** From 40 to 80, and three points to go from nothing to all. */
const somebody = (x: number) =>
  Math.max(0, Math.min(1, (x - 38) / 4, (82 - x) / 4));
const pointsOf = ({ data, width }: SmallPicture) =>
  Array.from({ length: data.length / 4 }, (_, i) => ({
    ...{ x: i % width, y: Math.floor(i / width) },
    color: [...data.subarray(i * 4, i * 4 + 3)],
    opacity: data[i * 4 + 3],
  }));
const apart = (one: readonly number[], two: readonly number[]) =>
  Math.max(...one.map((value, i) => Math.abs(value - two[i])));

describe("a blurred background", () => {
  it("has nothing of the colors of the people in front of it", () => {
    const { picture, mask } = scene(somebody);
    for (const spread of [2, 6, 20]) {
      const soft = softBackground(picture, mask, SIZE, spread);
      for (const { x, color, opacity } of pointsOf(soft)) {
        expect(opacity).toBe(255);
        const place = ((x + 0.5) * SIZE.width) / soft.width;
        // Far behind them, a weak blur has nothing else to go by.
        const isHidden = place > 50 && place < 70;
        if (!isHidden) expect(apart(color, GREEN)).toBeLessThan(12);
      }
    }
  });

  it("is as soft as somebody wants it, whatever size that needs", () => {
    const { picture, mask } = scene(() => 0);
    for (let at = 0; at < picture.length; at += 4)
      picture.set((at / 4) % SIZE.width < 60 ? [0, 0, 0] : [255, 0, 0], at);
    for (const spread of [7, 12, 20]) {
      const soft = softBackground(picture, mask, SIZE, spread);
      const row = pointsOf(soft).filter(({ y }) => y === 1);
      const wide = SIZE.width / soft.width;
      const at = (place: number) => {
        const index = place / wide - 0.5;
        const [before, after] = [Math.floor(index), Math.ceil(index)];
        const share = index - before;
        return row[before].color[0] * (1 - share) + row[after].color[0] * share;
      };
      // A round blur has 16 % of the other side this far from an edge.
      expect(at(60)).toBeGreaterThan(110);
      expect(at(60)).toBeLessThan(145);
      expect(at(60 - spread) / 255).toBeCloseTo(0.16, 1);
      expect(at(60 + spread) / 255).toBeCloseTo(0.84, 1);
    }
  });

  it("is much smaller than the picture, and still has its shape", () => {
    const { picture, mask } = scene(somebody);
    const weak = softBackground(picture, mask, SIZE, 1);
    expect([weak.width, weak.height]).toEqual([60, 40]);
    const strong = softBackground(picture, mask, SIZE, 40);
    expect(strong.width).toBeLessThan(12);
    expect(strong.width / strong.height).toBeCloseTo(1.5, 0);
  });

  it("has real colors where people cover everything", () => {
    const { picture, mask } = scene(() => 1);
    for (const { color } of pointsOf(softBackground(picture, mask, SIZE, 9)))
      expect(apart(color, RED)).toBeLessThan(3);
  });
});

describe("the colors of people at their outline", () => {
  const { picture, mask } = scene(somebody);
  const soft = softPeople(picture, mask, SIZE);

  it("are those right behind it, without anything that shines through", () => {
    const near = pointsOf(soft).filter(({ x }) => x >= 16 && x <= 44);
    for (const { color } of near) expect(apart(color, RED)).toBeLessThan(10);
  });

  it("only cover what is not all theirs", () => {
    const inRow = pointsOf(soft).filter(({ y }) => y === 10);
    const at = (x: number) => inRow[Math.floor(x / 2)].opacity;
    expect(at(60)).toBe(0);
    expect(at(39)).toBe(255);
    expect(at(10)).toBe(255);
  });
});
