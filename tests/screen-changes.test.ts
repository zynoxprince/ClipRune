import { beforeAll, describe, expect, it } from "vitest";
import {
  COLUMNS,
  COMPARED_SIZE,
  createScreenWatch,
  ROWS,
} from "../src/lib/screen-changes";
import { fields } from "./helpers/screens";

const WIDTH = COMPARED_SIZE;
const HEIGHT = 324;
/** Fields are 12 pixels wide and high at this size. */
const FIELD = WIDTH / COLUMNS;

beforeAll(() => {
  expect(HEIGHT / ROWS).toBe(FIELD);
});

type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
  light: number;
};
/** A gray screen with some boxes on it. */
function screen(boxes: readonly Box[] = [], light = 200) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(light);
  for (const { x, y, width, height, light } of boxes)
    for (let row = y; row < y + height; row++)
      data.fill(light, (row * WIDTH + x) * 4, (row * WIDTH + x + width) * 4);
  return { data, width: WIDTH, height: HEIGHT } as ImageData;
}

describe("what changes on a screen", () => {
  it("is nothing at first, and nothing while it stands still", () => {
    const watch = createScreenWatch();
    expect(watch(screen())).toEqual([]);
    expect(watch(screen())).toEqual([]);
  });

  it("is known by the fields that it is in", () => {
    const watch = createScreenWatch();
    watch(screen());
    const box = { x: 30, y: 60, width: 20, height: 12, light: 20 };
    // From the middle of the third field to the fifth one.
    expect(watch(screen([box]))).toEqual(fields([2, 4], [5, 5]));
    expect(watch(screen([box]))).toEqual([]);
    expect(watch(screen())).toEqual(fields([2, 4], [5, 5]));
  });

  it("reaches to the edges", () => {
    const watch = createScreenWatch();
    watch(screen());
    const box = { x: WIDTH - 5, y: HEIGHT - 5, width: 5, height: 5, light: 0 };
    expect(watch(screen([box]))).toEqual([COLUMNS * ROWS - 1]);
    const everything = { x: 0, y: 0, width: WIDTH, height: HEIGHT, light: 90 };
    expect(watch(screen([everything]))).toHaveLength(COLUMNS * ROWS);
  });

  it("is not what an encoder makes of it", () => {
    const watch = createScreenWatch();
    watch(screen());
    // Everything is a little darker, and single pixels are far off.
    expect(watch(screen([], 180))).toEqual([]);
    const dots = Array.from({ length: 20 }, (_, index) => ({
      ...{ x: index * 24, y: index * 12, width: 1, height: 2 },
      light: 0,
    }));
    expect(watch(screen(dots))).toEqual([]);
  });

  it("can take its time", () => {
    const watch = createScreenWatch();
    watch(screen());
    // Something fades in, too slowly to see from one look to the next.
    const seen = [180, 160, 140, 120, 100, 80].map(
      (light) =>
        watch(screen([{ x: 120, y: 120, width: 60, height: 60, light }]))
          .length,
    );
    expect(seen).toEqual([0, 25, 0, 25, 0, 25]);
  });

  it("starts anew when the picture has another size", () => {
    const watch = createScreenWatch();
    watch(screen());
    const small = {
      data: new Uint8ClampedArray(96 * 54 * 4),
      width: 96,
      height: 54,
    } as ImageData;
    expect(watch(small)).toEqual([]);
    expect(watch(small)).toEqual([]);
  });
});
