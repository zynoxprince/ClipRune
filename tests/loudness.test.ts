import { describe, expect, it } from "vitest";
import {
  createLoudnessMeter,
  MAX_LOUDNESS_WINDOWS,
  measureLoudness,
  overallLoudness,
  SILENT,
} from "@/lib/loudness";

const tone = (seconds: number, db: number, rate: number, frequency = 997) =>
  Float32Array.from(
    { length: Math.round(seconds * rate) },
    (_, at) =>
      10 ** (db / 20) * Math.sin((2 * Math.PI * frequency * at) / rate),
  );
const join = (...parts: Float32Array[]) => {
  const whole = new Float32Array(
    parts.reduce((length, part) => length + part.length, 0),
  );
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
};

describe("loudness", () => {
  it.each([16_000, 32_000, 44_100, 48_000, 96_000])(
    "gives the reference tone its documented value at %i Hz",
    (rate) => {
      // EBU Tech 3341: a 1 kHz tone at -23 dBFS on both sides has -23 LUFS.
      const side = tone(5, -23, rate);
      expect(measureLoudness([side, side], rate)).toBeCloseTo(-23, 1);
    },
  );
  it("counts one channel as heard from two speakers, and one side as half", () => {
    const side = tone(5, -23, 48_000);
    expect(measureLoudness([side], 48_000)).toBeCloseTo(-23, 1);
    const silence = new Float32Array(side.length);
    expect(measureLoudness([side, silence], 48_000)).toBeCloseTo(-26, 1);
  });
  it("hears low rumble less than speech, and high pitches more", () => {
    const at = (frequency: number) =>
      measureLoudness([tone(5, -23, 48_000, frequency)], 48_000)!;
    expect(at(30)).toBeLessThan(-30);
    expect(at(5000)).toBeGreaterThan(-20.5);
    expect(at(5000)).toBeLessThan(-18.5);
  });
  it("leaves pauses and very quiet parts out of the average", () => {
    const rate = 48_000;
    const speech = tone(10, -20, rate);
    const pause = new Float32Array(10 * rate);
    const whisper = tone(10, -45, rate);
    expect(measureLoudness([join(speech, pause)], rate)).toBeCloseTo(-20, 0);
    expect(measureLoudness([join(speech, whisper)], rate)).toBeCloseTo(-20, 0);
  });
  it("has no number for silence", () => {
    expect(measureLoudness([new Float32Array(48_000)], 48_000)).toBeUndefined();
    expect(overallLoudness([])).toBeUndefined();
    expect(overallLoudness([-SILENT, -SILENT])).toBeUndefined();
    // Too short to tell.
    expect(measureLoudness([tone(0.1, 0, 48_000)], 48_000)).toBeUndefined();
  });
});

describe("measuring a source as it streams by", () => {
  const rate = 16_000;
  const measure = (samples: Float32Array, size: number) => {
    const meter = createLoudnessMeter(samples.length, rate);
    for (let at = 0; at < samples.length; at += size)
      meter.add(samples.subarray(at, at + size));
    return meter.finish();
  };
  it("does not depend on how the sound is cut into chunks", () => {
    const samples = join(tone(1.3, -20, rate), tone(2.05, -35, rate));
    const whole = measure(samples, samples.length);
    expect(whole).toHaveLength(17);
    for (const size of [1, 333, 4096])
      expect(measure(samples, size)).toEqual(whole);
    expect(whole[2]).toBe(20);
    expect(whole[12]).toBe(35);
  });
  it("stores whole numbers from full scale to silence", () => {
    const samples = join(
      new Float32Array(rate).fill(NaN),
      new Float32Array(rate),
      tone(1, 20, rate),
    );
    const levels = measure(samples, 1000);
    expect(levels).toHaveLength(15);
    expect(levels[0]).toBe(SILENT);
    expect(levels[14]).toBe(0);
    for (const level of levels) {
      expect(Number.isInteger(level)).toBe(true);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(SILENT);
    }
  });
  it("keeps a day of video within what a project may store", () => {
    // Ten samples per second are enough to count windows.
    const seconds = 86_400;
    const meter = createLoudnessMeter(seconds * 10, 10);
    meter.add(new Float32Array(seconds * 10));
    expect(meter.finish()).toHaveLength(MAX_LOUDNESS_WINDOWS);
  });
  it("ignores samples beyond the promised length", () => {
    const meter = createLoudnessMeter(rate, rate);
    meter.add(tone(3, -20, rate));
    expect(meter.finish()).toHaveLength(5);
  });
});
