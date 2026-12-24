import { describe, expect, it } from "vitest";
import {
  MAX_CHUNK_FRAMES,
  readerOf,
  type AudioReader,
} from "../src/lib/audio-reader";
import { limitedNear } from "../src/lib/limit-near";
import { amplitude } from "../src/lib/loudness";

const RATE = 8000;
/** A tone that is far too loud for a file. */
const loud = (seconds: number, level = 1.6) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, index) => level * Math.sin(index / 3),
  );
async function render(
  reader: AudioReader,
  options?: Parameters<AudioReader["decode"]>[1],
) {
  const planes: number[][] = [];
  let first: number | undefined;
  let next = 0;
  await reader.decode((chunk) => {
    first ??= next = chunk.startFrame;
    expect(chunk.startFrame).toBe(next);
    expect(chunk.numberOfFrames).toBeGreaterThan(0);
    next += chunk.numberOfFrames;
    for (const [side, plane] of chunk.planes.entries()) {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      (planes[side] ??= []).push(...plane);
    }
  }, options);
  return { planes, first };
}
const loudest = (samples: ArrayLike<number>, from = 0, to = samples.length) => {
  let most = 0;
  for (let at = from; at < to; at++)
    most = Math.max(most, Math.abs(samples[at]));
  return most;
};
/** The biggest step from one sample to the next. */
const steepest = (samples: readonly number[]) =>
  samples.reduce(
    (most, value, at) =>
      at ? Math.max(most, Math.abs(value - samples[at - 1])) : 0,
    0,
  );
const CEILING = amplitude(-1.5);

describe("sound that must not get too loud somewhere", () => {
  it("is turned down there, and stays what it is elsewhere", async () => {
    const samples = loud(12);
    const stretches = [
      [2 * RATE, 3 * RATE],
      [9 * RATE, 10 * RATE],
    ] as const;
    const { planes, first } = await render(
      limitedNear(readerOf([samples], RATE), stretches),
    );
    expect(first).toBe(0);
    expect(planes[0]).toHaveLength(samples.length);
    for (const [from, to] of stretches)
      expect(loudest(planes[0], from, to)).toBeLessThan(CEILING * 1.001);
    for (const [from, to] of [
      [0, 1.94],
      [3.06, 8.94],
      [10.06, 12],
    ])
      expect(planes[0].slice(from * RATE, to * RATE)).toEqual([
        ...samples.subarray(from * RATE, to * RATE),
      ]);
    // It gets there step by step.
    expect(steepest(planes[0].slice(1.9 * RATE, 3.1 * RATE))).toBeLessThan(
      1.6 / 2.9,
    );
  });

  it("begins to get quieter in time, wherever a piece of it ends", async () => {
    const samples = loud(4);
    for (const from of [2 * MAX_CHUNK_FRAMES + 1, 2 * MAX_CHUNK_FRAMES + 90]) {
      const stretch = [from, from + RATE] as const;
      const { planes } = await render(
        limitedNear(readerOf([samples], RATE), [stretch]),
      );
      const around = planes[0].slice(from - RATE / 10, from + RATE / 10);
      expect(steepest(around)).toBeLessThan(1.6 / 2.9);
    }
  });

  it("does not change what is quiet enough", async () => {
    const samples = loud(3, 0.8);
    const { planes } = await render(
      limitedNear(readerOf([samples, samples], RATE), [[0, 3 * RATE]]),
    );
    expect(planes).toEqual([[...samples], [...samples]]);
  });

  it("turns both sides down together", async () => {
    const [left, right] = [loud(1), loud(1, 0.4)];
    const { planes } = await render(
      limitedNear(readerOf([left, right], RATE), [[0, RATE]]),
    );
    for (let at = 100; at < RATE; at += 99)
      expect(planes[1][at] * 4).toBeCloseTo(planes[0][at], 5);
  });

  it("can begin anywhere", async () => {
    const samples = loud(6);
    const reader = limitedNear(readerOf([samples], RATE), [
      [2 * RATE, 5 * RATE],
    ]);
    const all = await render(reader);
    const part = await render(reader, { startTime: 3, endTime: 4 });
    expect(part.first).toBe(3 * RATE);
    expect(part.planes[0]).toHaveLength(RATE);
    expect(loudest(part.planes[0])).toBeLessThan(CEILING * 1.001);
    // Only its first moments do not know yet what came before.
    for (let at = RATE / 2; at < RATE; at += 7)
      expect(part.planes[0][at]).toBeCloseTo(all.planes[0][3 * RATE + at], 2);
  });

  it("can be nothing at all, or shorter than a limiter looks ahead", async () => {
    const nothing = await render(
      limitedNear(readerOf([new Float32Array(0)], RATE), [[0, 10]]),
    );
    expect(nothing.planes).toEqual([]);
    const short = loud(1).slice(0, 7);
    const { planes, first } = await render(
      limitedNear(readerOf([short], RATE), []),
    );
    expect(first).toBe(0);
    expect(planes).toEqual([[...short]]);
  });
});
