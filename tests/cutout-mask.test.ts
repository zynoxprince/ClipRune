import { describe, expect, it } from "vitest";
import { createTracer, type Size } from "../src/lib/cutout-mask";

type Color = readonly [number, number, number];
/** What is at a place, in shares of the width and of the height. */
type Scene = (x: number, y: number) => { color: Color; isPerson: boolean };

const ROUGH: Size = { width: 64, height: 48 };
const FINE: Size = { width: 320, height: 240 };
const WALL: Color = [200, 180, 150];
const SHIRT: Color = [40, 80, 150];

const placesOf = ({ width, height }: Size) =>
  Array.from(
    { length: width * height },
    (_, i) =>
      [
        ((i % width) + 0.5) / width,
        (Math.floor(i / width) + 0.5) / height,
      ] as const,
  );
/** A picture of a scene, with a bit of the noise that every camera has. */
const pictureOf = (scene: Scene, size: Size, noise = 4) =>
  Uint8ClampedArray.from(
    placesOf(size).flatMap(([x, y], i) => [
      ...scene(x, y).color.map(
        (value, part) => value + (((i * 7 + part * 3) % 5) / 4 - 0.5) * noise,
      ),
      255,
    ]),
  );
/** What a model would say: about right, but soft and a bit to the side. */
const sharesOf = (
  scene: Scene,
  { off = 0, soft = 0 }: { off?: number; soft?: number } = {},
) =>
  Float32Array.from(placesOf(ROUGH), ([x, y]) => {
    let sum = 0;
    for (let part = 0; part < 9; part++)
      sum += +scene(x - off + ((part - 4) / 4) * soft, y).isPerson;
    return sum / 9;
  });
function trace(
  scene: Scene,
  shares: Float32Array,
  tracer = createTracer(ROUGH, FINE),
  size = FINE,
) {
  const mask = new Uint8ClampedArray(size.width * size.height * 4).fill(7);
  tracer.learn(pictureOf(scene, ROUGH), shares);
  tracer.trace(pictureOf(scene, size), mask);
  return placesOf(size).map(([x, y], i) => ({
    ...{ x, y, opacity: mask[i * 4 + 3] },
    color: [...mask.subarray(i * 4, i * 4 + 3)],
  }));
}
/** Somebody in a shirt, from one side to the other. */
const person =
  (from = 0.302, to = 0.703, wall = WALL): Scene =>
  (x, y) => {
    const isPerson = x > from && x < to && y > 0.2;
    return { isPerson, color: isPerson ? SHIRT : wall };
  };

describe("the outline of people", () => {
  it("is where the picture has an edge, and not where a model has it", () => {
    // It is off by one of its points, which are five of ours.
    const points = trace(person(), sharesOf(person(), { off: 1 / 64 }));
    const wrong = points.filter(
      ({ x, y, opacity }) =>
        y > 0.3 && Math.abs(opacity - 255 * +person()(x, y).isPerson) > 64,
    );
    expect(wrong).toEqual([]);
  });

  it("is sharp, although that of a model is soft", () => {
    const points = trace(person(), sharesOf(person(), { soft: 0.04 }));
    const row = points.filter(({ y }) => Math.abs(y - 0.6) < 0.5 / FINE.height);
    const between = row.filter(({ opacity }) => opacity > 13 && opacity < 242);
    expect(between.length).toBeLessThanOrEqual(3);
  });

  it("has no holes where the wall has the color of a face", () => {
    // It gets darker to the side, and ends in the color of the wall.
    const skin: Color = [120, 88, 70];
    const face: Scene = (x, y) => {
      const isPerson = Math.hypot((x - 0.5) / 0.25, (y - 0.5) / 0.36) < 1;
      const light = isPerson ? Math.max(0, 0.62 - x) * 280 : 0;
      return { isPerson, color: skin.map((c) => c + light) as never as Color };
    };
    const points = trace(face, sharesOf(face, { soft: 0.02 }));
    const inside = points.filter(
      ({ x, y }) => Math.hypot((x - 0.5) / 0.25, (y - 0.5) / 0.36) < 0.8,
    );
    const outside = points.filter(
      ({ x, y }) => Math.hypot((x - 0.5) / 0.25, (y - 0.5) / 0.36) > 1.25,
    );
    const least = Math.min(...inside.map(({ opacity }) => opacity));
    const most = Math.max(...outside.map(({ opacity }) => opacity));
    expect(least).toBeGreaterThan(240);
    expect(most).toBeLessThan(15);
  });

  it("does not depend on what somebody wears, or on what hangs on a wall", () => {
    const busy: Scene = (x, y) => {
      const { isPerson } = person()(x, y);
      const isOdd = (Math.floor(x * 14) + Math.floor(y * 10)) % 2 > 0;
      const shirt: Color = isOdd ? [170, 40, 40] : [30, 50, 120];
      const wall: Color = isOdd ? [210, 205, 190] : [120, 150, 110];
      return { isPerson, color: isPerson ? shirt : wall };
    };
    const points = trace(busy, sharesOf(busy, { soft: 0.02 }));
    const wrong = points.filter(
      ({ x, y, opacity }) =>
        Math.abs(opacity - 255 * +busy(x, y).isPerson) > 128,
    );
    expect(wrong.length / points.length).toBeLessThan(0.02);
  });

  it("is not there where nobody is, and not where somebody fills it all", () => {
    for (const share of [0, 1]) {
      const all = sharesOf(person()).fill(share);
      const opacities = trace(person(), all).map(({ opacity }) => opacity);
      expect(new Set(opacities)).toEqual(new Set([255 * share]));
    }
  });

  it("says something about every point of any size, and changes no color", () => {
    const size = { width: 37, height: 101 };
    const tracer = createTracer({ width: 18, height: 26 }, size);
    const mask = new Uint8ClampedArray(size.width * size.height * 4).fill(7);
    const rough = pictureOf(person(), { width: 18, height: 26 });
    for (const share of [1, 0]) {
      tracer.learn(rough, new Float32Array(18 * 26).fill(share));
      tracer.trace(pictureOf(person(), size), mask);
      for (let at = 0; at < mask.length; at += 4)
        expect([...mask.subarray(at, at + 4)]).toEqual([
          ...[7, 7, 7],
          255 * share,
        ]);
    }
  });

  it("only knows the picture that it has learned from last", () => {
    const tracer = createTracer(ROUGH, FINE);
    trace(person(0.1, 0.4), sharesOf(person(0.1, 0.4)), tracer);
    const again = trace(person(), sharesOf(person()), tracer);
    expect(again).toEqual(trace(person(), sharesOf(person())));
  });
});
