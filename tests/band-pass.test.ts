import { describe, expect, it } from "vitest";
import { createBandPass } from "../src/lib/band-pass";
import { SOUND_RATE } from "../src/lib/waveform";
import { talk } from "./fixtures/made-up-talk";
import { level } from "./fixtures/noisy-voice";

const tone = (frequency: number) =>
  Float32Array.from({ length: SOUND_RATE }, (_, index) =>
    Math.sin((2 * Math.PI * frequency * index) / SOUND_RATE),
  );

describe("one band of a sound", () => {
  /** How much of a tone is left, in decibels. */
  const left = (frequency: number, low = 500, high = 1000) => {
    const sound = tone(frequency);
    const passed = new Float32Array(sound.length);
    createBandPass(low, high)(sound, passed);
    // The filter needs a moment to begin.
    return level(passed, 0.5, 1, SOUND_RATE) - level(sound, 0.5, 1, SOUND_RATE);
  };

  it("goes through as it is, and nothing else does", () => {
    expect(left(707)).toBeCloseTo(0, 1);
    for (const edge of [500, 1000]) expect(left(edge)).toBeCloseTo(-6, 0);
    expect(left(250)).toBeLessThan(-20);
    expect(left(125)).toBeLessThan(-33);
    expect(left(2000)).toBeLessThan(-20);
    expect(left(4000)).toBeLessThan(-33);
    expect(left(1000, 300, 3400)).toBeCloseTo(0, 1);
    // The edges of a wide one are not that exact.
    for (const edge of [300, 3400])
      expect(Math.abs(left(edge, 300, 3400) + 6)).toBeLessThan(1.5);
    expect(left(4600, 3500, 6000)).toBeCloseTo(0, 1);
  });

  it("is the same however a sound comes in", () => {
    const sound = talk(2);
    const whole = new Float64Array(sound.length);
    createBandPass(300, 3400)(sound, whole);
    const filter = createBandPass(300, 3400);
    const parts = new Float64Array(sound.length);
    for (let at = 0, size = 1; at < sound.length; at += size, size += 377)
      filter(sound.subarray(at, at + size), parts.subarray(at, at + size));
    expect(parts).toEqual(whole);
  });
});
