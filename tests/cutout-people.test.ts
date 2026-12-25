import { describe, expect, it } from "vitest";
import {
  calmDown,
  presence,
  whereabouts,
  type Area,
} from "../src/lib/cutout-people";

const SIZE = { width: 64, height: 32 };
/** Shares of a picture in which somebody is in a part of it. */
const somebody = (area: Area, share = 1) =>
  Float32Array.from({ length: SIZE.width * SIZE.height }, (_, i) => {
    const x = ((i % SIZE.width) + 0.5) / SIZE.width;
    const y = (Math.floor(i / SIZE.width) + 0.5) / SIZE.height;
    const isIn =
      x > area.x &&
      x < area.x + area.width &&
      y > area.y &&
      y < area.y + area.height;
    return isIn ? share : 0;
  });
const LEFT: Area = { x: 0, y: 0, width: 0.5, height: 1 };
const RIGHT: Area = { x: 0.5, y: 0, width: 0.5, height: 1 };
const ALL: Area = { x: 0, y: 0, width: 1, height: 1 };

describe("an outline from one picture to the next", () => {
  it("is calmed where nobody is sure, and not where somebody moves", () => {
    const shares = Float32Array.of(0.5, 0.6, 1, 0, 0.9);
    calmDown(shares, Float32Array.of(1, 0.6, 0, 1, 0.1));
    const [unsure, same, comes, leaves, likely] = shares;
    expect(unsure).toBeCloseTo(0.75);
    expect(same).toBeCloseTo(0.6);
    expect([comes, leaves]).toEqual([1, 0]);
    expect(likely).toBeCloseTo(0.756);
  });
});

describe("where people are", () => {
  it("is known for every part of a picture", () => {
    const { columns, rows, shares } = whereabouts(
      somebody({ x: 0.125, y: 0, width: 0.25, height: 0.5 }),
      SIZE,
    );
    expect([columns, rows]).toEqual([8, 4]);
    const seen = shares.flatMap((share, i) => (share ? [i] : []));
    expect(seen).toEqual([1, 2, 9, 10]);
    expect(shares[1]).toBe(1);
  });

  it("leaves out what is more likely nobody", () => {
    expect(
      whereabouts(somebody(ALL, 0.49), SIZE).shares.every((share) => !share),
    ).toBe(true);
    expect(
      whereabouts(somebody(ALL, 0.5), SIZE).shares.every((share) => share),
    ).toBe(true);
  });

  it("fits pictures of which the last parts are not whole", () => {
    const size = { width: 20, height: 9 };
    const { columns, rows, shares } = whereabouts(
      new Float32Array(180).fill(1),
      size,
    );
    expect([columns, rows]).toEqual([3, 2]);
    expect(shares.reduce((sum, share) => sum + share * 64, 0)).toBe(180);
  });
});

describe("whether somebody is seen", () => {
  const inLeft = whereabouts(
    somebody({ x: 0.1, y: 0.1, width: 0.3, height: 0.8 }),
    SIZE,
  );

  it("depends on the part of the picture that is seen", () => {
    expect(presence(inLeft, ALL)).toBe(1);
    expect(presence(inLeft, LEFT)).toBe(1);
    expect(presence(inLeft, RIGHT)).toBe(0);
    // A part of this view is beyond the edge of the picture.
    expect(presence(inLeft, { x: -0.5, y: 0, width: 1, height: 1 })).toBe(1);
    expect(presence(inLeft, { x: 1.2, y: 0, width: 0.5, height: 1 })).toBe(0);
  });

  it("goes little by little when somebody leaves", () => {
    const shares = [2, 10, 14, 18, 22, 26].map((points) => {
      const seen = new Float32Array(SIZE.width * SIZE.height);
      seen.fill(1, 0, points);
      return presence(whereabouts(seen, SIZE), ALL);
    });
    expect(shares[0]).toBe(0);
    expect(shares.at(-1)).toBe(1);
    for (let i = 1; i < shares.length; i++)
      expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1]);
    const between = shares.filter((share) => share > 0 && share < 1);
    expect(between.length).toBeGreaterThanOrEqual(3);
  });
});
