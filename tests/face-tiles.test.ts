import { describe, expect, it } from "vitest";
import { closerRects, mergeDetections, tileRects } from "@/lib/face-tiles";

describe("face detection tiles", () => {
  it("starts with the full frame and covers every pixel", () => {
    const tiles = tileRects(640, 360);
    expect(tiles[0]).toEqual({ x: 0, y: 0, w: 640, h: 360 });
    expect(tiles.length).toBeGreaterThan(4);
    for (const tile of tiles.slice(1)) {
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.y).toBeGreaterThanOrEqual(0);
      expect(tile.x + tile.w).toBeLessThanOrEqual(640);
      expect(tile.y + tile.h).toBeLessThanOrEqual(360);
      expect(tile.w).toBeLessThan(640);
    }
    // Neighbouring columns overlap so a face on a seam is whole in some tile.
    const xs = [...new Set(tiles.slice(1).map((t) => t.x))].sort(
      (a, b) => a - b,
    );
    for (let i = 1; i < xs.length; i++)
      expect(xs[i] - xs[i - 1]).toBeLessThan(tiles[1].w);
    expect(Math.max(...tiles.slice(1).map((t) => t.x + t.w))).toBe(640);
  });

  it("handles small and portrait frames", () => {
    expect(tileRects(100, 100).length).toBeGreaterThanOrEqual(1);
    for (const t of tileRects(360, 640)) expect(t.w * t.h).toBeGreaterThan(0);
  });

  it.each([
    [1920, 1080],
    [1080, 1920],
    [3840, 2160],
    [1280, 720],
  ])("takes a closer look at every part of %i × %i pixels", (width, height) => {
    const tiles = closerRects(width, height);
    // Every place is in the middle part of some tile, or at an edge.
    for (let y = 0; y <= height; y += height / 40)
      for (let x = 0; x <= width; x += width / 40) {
        const face = Math.min(width, height) * 0.08;
        const whole = tiles.some(
          (tile) =>
            Math.max(0, x - face / 2) >= tile.x &&
            Math.min(width, x + face / 2) <= tile.x + tile.w &&
            Math.max(0, y - face / 2) >= tile.y &&
            Math.min(height, y + face / 2) <= tile.y + tile.h,
        );
        expect(whole, `${x}, ${y}`).toBe(true);
      }
    expect(tiles.length).toBeLessThan(50);
    expect(tiles.every(({ w, h }) => w === h && w >= 200)).toBe(true);
  });

  it("does not look closer than a small video can show", () => {
    expect(closerRects(320, 180)).toEqual([]);
    expect(closerRects(640, 360)).toEqual([]);
    expect(closerRects(854, 480).length).toBeGreaterThan(4);
  });

  it("merges the same face seen in several tiles, keeping the best", () => {
    const face = (x: number, confidence: number) => ({
      x,
      y: 50,
      width: 60,
      height: 70,
      confidence,
    });
    const merged = mergeDetections([
      face(100, 0.7),
      face(104, 0.95),
      face(96, 0.8),
      face(400, 0.9),
    ]);
    expect(merged).toEqual([face(104, 0.95), face(400, 0.9)]);
  });

  it("drops a clipped fragment inside a whole face", () => {
    const whole = { x: 100, y: 100, width: 80, height: 90, confidence: 0.9 };
    const part = { x: 120, y: 120, width: 30, height: 30, confidence: 0.7 };
    expect(mergeDetections([part, whole])).toEqual([whole]);
  });
});
