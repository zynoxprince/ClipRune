import { describe, expect, it } from "vitest";
import {
  createLevelMeter,
  levelAt,
  LEVELS_PER_SECOND,
  readLevels,
} from "../src/lib/sound-levels";

const RATE = 16_000;
/** A tone whose amplitude changes over time. */
const tone = (seconds: number, amplitude: (time: number) => number) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, index) =>
      amplitude(index / RATE) * Math.sin((2 * Math.PI * 440 * index) / RATE),
  );
function hear(samples: Float32Array, chunk = samples.length) {
  const meter = createLevelMeter(RATE);
  for (let from = 0; from < samples.length; from += chunk)
    meter.add(samples.subarray(from, from + chunk));
  return meter.finish();
}

describe("levels of a recording", () => {
  it("hears silence, speech and pauses", () => {
    const levels = readLevels(
      hear(tone(3, (time) => (time < 1 ? 0 : time < 2 ? 0.3 : 0.03))),
    );
    expect(levels).toHaveLength(3 * LEVELS_PER_SECOND);
    expect(levelAt(levels, 0.5)).toBe(0);
    expect(levelAt(levels, 1.5)).toBeCloseTo(1, 1);
    // Twenty decibels quieter is still something to see.
    expect(levelAt(levels, 2.5)).toBeCloseTo(1 / 3, 1);
  });

  it("makes as much of a quiet recording as of a loud one", () => {
    const speech = (time: number) => (time % 0.4 < 0.3 ? 1 : 0.1);
    const shapes = [0.9, 0.05].map((gain) => [
      ...readLevels(hear(tone(4, (time) => gain * speech(time)))),
    ]);
    for (const [index, level] of shapes[0].entries())
      expect(shapes[1][index]).toBeCloseTo(level, 1);
    expect(Math.max(...shapes[1])).toBe(1);
  });

  it("does not depend on how the sound arrives, and keeps its last moment", () => {
    const samples = tone(1.23, (time) => time / 2);
    const text = hear(samples);
    expect(text).toHaveLength(25);
    for (const chunk of [7, 800, 5_003])
      expect(hear(samples, chunk)).toBe(text);
  });

  it("stays silent for nothing, and for broken samples", () => {
    expect([...readLevels(hear(new Float32Array(RATE)))]).toEqual(
      Array(20).fill(0),
    );
    expect([...readLevels("")]).toEqual([]);
    expect(levelAt(readLevels(""), 3)).toBe(0);
    const broken = tone(1, () => 0.5).map((value, index) =>
      index % 900 ? value : NaN,
    );
    expect(Math.min(...readLevels(hear(broken)))).toBeGreaterThan(0.9);
  });

  it("moves without steps, and rests outside of the recording", () => {
    const levels = Float32Array.of(0, 1, 0.5);
    expect(levelAt(levels, 0.025)).toBeCloseTo(0);
    expect(levelAt(levels, 0.05)).toBeCloseTo(0.5);
    expect(levelAt(levels, 0.075)).toBeCloseTo(1);
    expect(levelAt(levels, 0.1)).toBeCloseTo(0.75);
    expect(levelAt(levels, -1)).toBe(0);
    expect(levelAt(levels, 99)).toBe(0);
  });

  it("takes a character for each moment, whatever the length", () => {
    const text = hear(tone(60, () => 0.2));
    expect(text).toMatch(/^[A-Za-z0-9+/]{1200}$/);
  });
});
