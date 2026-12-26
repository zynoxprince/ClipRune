import { describe, expect, it } from "vitest";
import {
  COHERE_VIEW,
  createMelBands,
  GIGAAM_VIEW,
  type SoundView,
} from "@/lib/mel-bands";

/** Low and high tones, the latter of which come and go. */
const sound = Float32Array.from(
  { length: 4000 },
  (_, i) =>
    0.3 * Math.sin(0.05 * i) + (i % 800 < 400 ? 0.2 * Math.sin(0.9 * i) : 0),
);

describe("what a speech model sees of a sound", () => {
  // NumPy has worked these out with the filters that come with the models.
  it.each<[string, SoundView, number, [number, number, number][]]>([
    [
      "Cohere Transcribe",
      COHERE_VIEW,
      25,
      [
        [0, 0, 4.706],
        [0, 9, 4.542],
        [3, 2, -0.092],
        [7, 40, 0.427],
        [12, 63, 0.662],
        [24, 20, -1.254],
      ],
    ],
    [
      "GigaAM",
      GIGAAM_VIEW,
      24,
      [
        [0, 0, 1.113],
        [0, 9, -4.543],
        [3, 2, 5.388],
        [7, 40, -1.334],
        [12, 63, -5.107],
        [23, 20, -11.435],
      ],
    ],
  ])("is what %s was trained with", (_, view, frames, expected) => {
    const seen = createMelBands(view)(sound);
    expect(seen.frames).toBe(frames);
    expect(seen.data).toHaveLength(frames * view.bands);
    for (const [frame, band, value] of expected)
      expect(seen.data[frame * view.bands + band]).toBeCloseTo(value, 2);
  });
  it("is finite for silence, and empty for next to nothing", () => {
    for (const view of [COHERE_VIEW, GIGAAM_VIEW]) {
      const see = createMelBands(view);
      expect(see(new Float32Array(1600)).data.every(Number.isFinite)).toBe(
        true,
      );
      expect(see(new Float32Array(100)).frames).toBe(0);
    }
  });
});
