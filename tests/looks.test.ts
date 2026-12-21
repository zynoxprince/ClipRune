import { describe, expect, it } from "vitest";
import {
  applyLookToPixels,
  LOOKS,
  lookFilter,
  lookMatrix,
  lookSteps,
} from "../src/lib/looks";

const apply = (steps: Parameters<typeof lookMatrix>[0], pixel: number[]) => {
  const data = new Uint8ClampedArray([...pixel, 255]);
  applyLookToPixels(data, steps);
  return [...data];
};

describe("color looks", () => {
  it("leaves untouched settings untouched", () => {
    expect(lookFilter(lookSteps({}))).toBe("none");
    expect(
      lookFilter(
        lookSteps({
          look: "none",
          brightness: 100,
          contrast: 100,
          saturation: 100,
        }),
      ),
    ).toBe("none");
    expect(apply([], [12, 130, 250])).toEqual([12, 130, 250, 255]);
  });
  it("adds the creator's adjustments after the chosen look", () => {
    expect(
      lookFilter(lookSteps({ look: "mono", brightness: 120, saturation: 50 })),
    ).toBe("grayscale(1) contrast(1.08) brightness(1.2) saturate(0.5)");
  });
  it("matches the CSS filter definitions for each step", () => {
    expect(apply([["brightness", 1.5]], [100, 40, 200])).toEqual([
      150, 60, 255, 255,
    ]);
    expect(apply([["contrast", 0]], [0, 90, 255]).slice(0, 3)).toEqual([
      128, 128, 128,
    ]);
    const gray = apply([["grayscale", 1]], [255, 0, 0]);
    expect(gray.slice(0, 3)).toEqual([54, 54, 54]);
    expect(apply([["saturate", 0]], [255, 0, 0]).slice(0, 3)).toEqual([
      54, 54, 54,
    ]);
    // Full sepia of white clips red and green, as published.
    expect(apply([["sepia", 1]], [255, 255, 255]).slice(0, 3)).toEqual([
      255, 255, 239,
    ]);
  });
  it("keeps neutral tones neutral in every black and white look", () => {
    for (const id of ["mono", "noir"] as const) {
      const steps = LOOKS.find((look) => look.id === id)!.steps;
      const [r, g, b] = apply(steps, [200, 30, 90]);
      expect(r).toBe(g);
      expect(g).toBe(b);
    }
  });
  it("never changes transparency", () => {
    for (const look of LOOKS) {
      const data = new Uint8ClampedArray([10, 20, 30, 77]);
      applyLookToPixels(data, look.steps);
      expect(data[3]).toBe(77);
    }
  });
});
