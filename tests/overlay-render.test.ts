import { describe, expect, it } from "vitest";
import {
  clipProgress,
  contrastInk,
  headlineAlpha,
} from "../src/lib/overlay-render";
import { captionEntrance } from "../src/lib/caption-render";

describe("text on colored backgrounds", () => {
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  it("always picks a readable ink", () => {
    for (const color of [
      "#d4f77d",
      "#ffffff",
      "#ffd166",
      "#7c3aed",
      "#ef4444",
      "#000000",
      "#777777",
      "#e879f9",
    ]) {
      const [a, b] = [luminance(color), luminance(contrastInk(color))].sort(
        (x, y) => y - x,
      );
      // 3:1 is the WCAG minimum for large bold text.
      expect((a + 0.05) / (b + 0.05), color).toBeGreaterThan(3);
    }
  });
});

describe("clip title timing", () => {
  const clip = { start: 10, end: 20 };
  it("is there from the very first frame and leaves on time", () => {
    expect(headlineAlpha({}, clip, 10)).toBe(1);
    expect(headlineAlpha({}, clip, 13)).toBe(1);
    expect(headlineAlpha({}, clip, 14)).toBe(0);
    expect(headlineAlpha({}, clip, 13.9)).toBeGreaterThan(0);
    expect(headlineAlpha({}, clip, 13.9)).toBeLessThan(1);
  });
  it("can stay for the whole clip but never shows outside it", () => {
    const always = { headlineSeconds: 0 };
    expect(headlineAlpha(always, clip, 20)).toBe(1);
    expect(headlineAlpha(always, clip, 9.9)).toBe(0);
    expect(headlineAlpha(always, clip, 20.1)).toBe(0);
  });
  it("counts seconds a viewer sees, not removed footage", () => {
    const cut = {
      ...clip,
      cuts: [{ start: 11, end: 16, kind: "manual" as const }],
    };
    expect(headlineAlpha({}, cut, 17)).toBe(1);
  });
});

describe("progress", () => {
  it("runs evenly across cuts from empty to full", () => {
    const clip = {
      start: 10,
      end: 20,
      cuts: [{ start: 12, end: 14, kind: "pause" as const }],
    };
    expect(clipProgress(clip, 10)).toBe(0);
    expect(clipProgress(clip, 12)).toBeCloseTo(0.25);
    expect(clipProgress(clip, 14)).toBeCloseTo(0.25);
    expect(clipProgress(clip, 20)).toBe(1);
    expect(clipProgress(clip, 99)).toBe(1);
    expect(clipProgress(clip, 0)).toBe(0);
  });
});

describe("caption entrances", () => {
  it("settle completely, so a resting caption is drawn normally", () => {
    for (const animation of ["pop", "fade", "rise"] as const) {
      expect(captionEntrance(animation, 0)!.alpha).toBe(0);
      expect(captionEntrance(animation, 0.3)).toBeNull();
    }
    expect(captionEntrance("none", 0)).toBeNull();
    expect(captionEntrance(undefined, 0)).toBeNull();
  });
});
