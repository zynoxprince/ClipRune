import { describe, expect, it } from "vitest";
import { fitWithin, svgSize, visiblePart } from "@/lib/picture-file";

describe("sizes of pictures", () => {
  it("never enlarges a picture", () => {
    expect(fitWithin({ width: 300, height: 200 }, { side: 4096 })).toEqual({
      width: 300,
      height: 200,
    });
  });
  it("keeps the shape within both limits", () => {
    const photo = fitWithin(
      { width: 8000, height: 6000 },
      { side: 4096, pixels: 4_000_000 },
    );
    expect(photo.width / photo.height).toBeCloseTo(4 / 3, 2);
    expect(photo.width * photo.height).toBeLessThan(4_010_000);
    const panorama = fitWithin(
      { width: 20_000, height: 100 },
      { side: 4096, pixels: 4_000_000 },
    );
    expect(panorama).toEqual({ width: 4096, height: 20 });
    expect(fitWithin({ width: 9000, height: 1 }, { side: 90 })).toEqual({
      width: 90,
      height: 1,
    });
  });
});

describe("sizes of drawings", () => {
  it("reads their own size, or the shape of what they show", () => {
    expect(svgSize({ width: "120px", height: "60" })).toEqual({
      width: 120,
      height: 60,
    });
    expect(
      svgSize({ width: "100%", height: "100%", viewBox: "0 0 24 12" }),
    ).toEqual({ width: 24, height: 12 });
    expect(svgSize({ viewBox: " 0,0, 5 ,10 " })).toEqual({
      width: 5,
      height: 10,
    });
  });
  it("finds none where there is none", () => {
    expect(svgSize({})).toBeUndefined();
    expect(svgSize({ width: "0", height: "10" })).toBeUndefined();
    expect(svgSize({ viewBox: "0 0 none" })).toBeUndefined();
  });
});

describe("empty space around a logo", () => {
  const image = (width: number, height: number, seen: [number, number][]) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (const [x, y] of seen) data[(y * width + x) * 4 + 3] = 255;
    return { data, width, height } as unknown as ImageData;
  };
  it("is found on every side", () => {
    expect(
      visiblePart(
        image(10, 8, [
          [3, 2],
          [6, 5],
        ]),
      ),
    ).toEqual({ x: 3, y: 2, width: 4, height: 4 });
    expect(visiblePart(image(3, 3, [[1, 1]]))).toEqual({
      x: 1,
      y: 1,
      width: 1,
      height: 1,
    });
  });
  it("is all there is when a file has nothing to see", () => {
    expect(visiblePart(image(5, 5, []))).toBeUndefined();
  });
});
