import { describe, expect, it } from "vitest";
import { createFineWave, PEAK_RATE, peaksBetween } from "../src/lib/fine-wave";
import { SOUND_RATE } from "../src/lib/waveform";

const rounded = (values: Iterable<number>) =>
  [...values].map((value) => Math.round(value * 1000) / 1000);

describe("a wave to look at from very near", () => {
  it("shows a clap where it is, however the sound comes in", () => {
    const sound = new Float32Array(2 * SOUND_RATE).fill(0.05);
    // For three thousandths of a second, louder than everything else.
    sound.fill(-0.5, 0.735 * SOUND_RATE, 0.738 * SOUND_RATE);
    for (const size of [sound.length, 1000, 7]) {
      const wave = createFineWave(2);
      for (let at = 0; at < sound.length; at += size)
        wave.add(sound.subarray(at, at + size));
      const peaks = wave.finish();
      expect(peaks).toHaveLength(2 * PEAK_RATE);
      expect(peaks.indexOf(1)).toBe(73);
      expect(rounded(new Set(peaks))).toEqual([0.1, 1]);
    }
  });

  it("is silent where there is nothing to hear", () => {
    const wave = createFineWave(0.055);
    wave.add(new Float32Array(300));
    expect([...wave.finish()]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(wave.isSilent()).toBe(true);
    // The least that a file with 16 bits can say, which nobody hears either
    wave.add(new Float32Array(300).fill(-1 / 32768));
    expect(wave.isSilent()).toBe(true);
    wave.add(new Float32Array(20).fill(-0.0005));
    expect(wave.isSilent()).toBe(false);
    // Files can go on for a moment longer than they say.
    const longer = createFineWave(0.01);
    longer.add(new Float32Array(500).fill(0.2));
    expect([...longer.finish()]).toEqual([1]);
  });

  it("has the highest of each step, for any part of it", () => {
    const peaks = Float32Array.from(
      { length: 100 },
      (_, index) => (index % 10) / 10,
    );
    peaks[42] = 1;
    const between = (start: number, end: number, count: number) =>
      rounded(peaksBetween(peaks, { start, end }, count));
    expect(between(0, 1, 5)).toEqual([0.9, 0.9, 1, 0.9, 0.9]);
    expect(between(0.4, 0.45, 5)).toEqual([0, 0.1, 1, 0.3, 0.4]);
    // From very near, one of them is there more than once.
    expect(between(0.42, 0.44, 4)).toEqual([1, 1, 0.3, 0.3]);
    // There is nothing before it, or after it.
    expect(between(-0.1, 0.1, 2)).toEqual([0, 0.9]);
    expect(between(0.95, 1.15, 4)).toEqual([0.9, 0, 0, 0]);
  });
});
