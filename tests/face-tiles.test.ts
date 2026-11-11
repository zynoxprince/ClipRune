import { describe, expect, it } from "vitest";
import { mergeDetections, tileRects } from "@/lib/face-tiles";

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

  it("merges the same face seen in several tiles, keeping the best", () => {
    const box = (x: number, confidence: number) => ({
      box: { x, y: 50, w: 60, h: 70 },
      confidence,
      mouth: { x: x + 30, y: 100 },
    });
    const merged = mergeDetections([
      box(100, 0.7),
      box(104, 0.95),
      box(96, 0.8),
      box(400, 0.9),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].confidence).toBe(0.95);
    expect(merged.map((m) => Math.round(m.box.x / 100))).toEqual([1, 4]);
  });

  it("drops a clipped fragment inside a whole face", () => {
    const merged = mergeDetections([
      { box: { x: 100, y: 100, w: 80, h: 90 }, confidence: 0.9 },
      { box: { x: 120, y: 120, w: 30, h: 30 }, confidence: 0.7 },
    ]);
    expect(merged).toHaveLength(1);
  });
});
