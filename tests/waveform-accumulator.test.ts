import { describe, expect, it } from "vitest";
import { buildWaveform, createWaveformAccumulator } from "../src/lib/waveform";

describe("incremental waveform accumulation", () => {
  it("preserves uneven bin boundaries and rounds only after global normalization", () => {
    const samples = new Float32Array([
      0.1,
      -1 / 3,
      0,
      0.444444,
      NaN,
      Infinity,
      -0.777777,
      -1,
    ]);
    const accumulator = createWaveformAccumulator(samples.length, 4, 3);
    accumulator.add(samples.subarray(0, 1), 0);
    accumulator.add(samples.subarray(1, 4), 1);
    accumulator.add(samples.subarray(4, 7), 4);
    accumulator.add(samples.subarray(7), 7);
    expect(accumulator.finish()).toEqual({
      duration: 2,
      peaks: [0.333, 0.444, 1],
    });
  });

  it("matches full-buffer waveforms across deterministic chunk partitions and bin counts", () => {
    const samples = Float32Array.from({ length: 4103 }, (_, index) => {
      if (index % 29 === 0) return NaN;
      if (index % 31 === 0) return Infinity;
      if (index % 37 === 0) return -Infinity;
      return Math.sin(index * 1.73) * ((index % 17) + 1);
    });
    samples[samples.length - 1] = -19;
    for (const bins of [1, 7, 1200, Infinity]) {
      const expected = buildWaveform(samples, 16000, bins);
      for (const partition of [[4103], [1], [2, 7, 1, 11], [31, 5, 97]]) {
        const accumulator = createWaveformAccumulator(
          samples.length,
          16000,
          bins,
        );
        let part = 0;
        for (let start = 0; start < samples.length; part++) {
          const end = Math.min(
            samples.length,
            start + partition[part % partition.length],
          );
          accumulator.add(samples.subarray(start, end), start);
          start = end;
        }
        expect(accumulator.finish()).toEqual(expected);
      }
    }
  });

  it("produces zero peaks for silence and exclusively nonfinite amplitudes", () => {
    for (const samples of [
      new Float32Array(5),
      new Float32Array([NaN, Infinity, -Infinity, NaN, Infinity]),
    ]) {
      const accumulator = createWaveformAccumulator(samples.length, 5, 3);
      accumulator.add(samples.subarray(0, 2), 0);
      accumulator.add(samples.subarray(2), 2);
      expect(accumulator.finish()).toEqual({ duration: 1, peaks: [0, 0, 0] });
    }
  });

  it("uses the existing sample-rate and bin defaults", () => {
    const samples = new Float32Array(16001);
    samples[samples.length - 1] = 1;
    const accumulator = createWaveformAccumulator(samples.length);
    accumulator.add(samples, 0);
    const waveform = accumulator.finish();
    expect(waveform).toEqual(buildWaveform(samples));
    expect(waveform.duration).toBe(16001 / 16000);
    expect(waveform.peaks).toHaveLength(1200);
    expect(waveform.peaks.at(-1)).toBe(1);
  });

  it.each([
    [0, 1],
    [-3, 1],
    [-Infinity, 1],
    [0.9, 1],
    [3.9, 3],
    [4097, 4096],
    [Infinity, 4096],
  ])("clamps %s requested bins to %s", (bins, count) => {
    const samples = new Float32Array(5000);
    samples[4999] = 1;
    const accumulator = createWaveformAccumulator(samples.length, 16000, bins);
    accumulator.add(samples, 0);
    const result = accumulator.finish();
    expect(result.peaks).toHaveLength(count);
    expect(result).toEqual(buildWaveform(samples, 16000, bins));
  });

  it("caps bins at the frame count and rejects NaN bins", () => {
    const samples = new Float32Array([0.25, -0.5]);
    const accumulator = createWaveformAccumulator(2, 0.5, Infinity);
    accumulator.add(samples, 0);
    expect(accumulator.finish()).toEqual({ duration: 4, peaks: [0.5, 1] });
    expect(() => createWaveformAccumulator(2, 16000, NaN)).toThrow();
  });

  it("validates frame counts, sample rates, and the inclusive 24-hour boundary", () => {
    for (const total of [
      0,
      -1,
      0.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ])
      expect(() => createWaveformAccumulator(total)).toThrow();
    for (const rate of [0, -1, NaN, Infinity, -Infinity])
      expect(() => createWaveformAccumulator(1, rate)).toThrow();
    expect(() => createWaveformAccumulator(1, Number.MIN_VALUE)).toThrow();
    expect(() => createWaveformAccumulator(5, 4 / 86400)).toThrow();
    expect(() =>
      createWaveformAccumulator(
        Number.MAX_SAFE_INTEGER,
        Number.MAX_SAFE_INTEGER,
      ),
    ).not.toThrow();
    const boundary = createWaveformAccumulator(4, 4 / 86400);
    boundary.add(new Float32Array(4), 0);
    expect(boundary.finish().duration).toBe(86400);
  });

  it("rejects invalid chunks and offsets without consuming or corrupting valid data", () => {
    const accumulator = createWaveformAccumulator(4, 2, 2);
    accumulator.add(new Float32Array([1, 2]), 0);
    for (const chunk of [new Float32Array(), [3], new Float64Array([3]), null])
      expect(() => accumulator.add(chunk as Float32Array, 2)).toThrow();
    for (const start of [
      -1,
      1,
      3,
      2.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ])
      expect(() => accumulator.add(new Float32Array([3]), start)).toThrow();
    expect(() => accumulator.add(new Float32Array([99, 99, 99]), 2)).toThrow();
    accumulator.add(new Float32Array([3, 4]), 2);
    expect(accumulator.finish()).toEqual({ duration: 2, peaks: [0.5, 1] });
  });

  it("recovers after premature finish and closes after successful finish", () => {
    const accumulator = createWaveformAccumulator(4, 4, 2);
    expect(() => accumulator.finish()).toThrow("incomplete");
    accumulator.add(new Float32Array([1, 2]), 0);
    expect(() => accumulator.finish()).toThrow("incomplete");
    accumulator.add(new Float32Array([3, 4]), 2);
    expect(accumulator.finish()).toEqual({ duration: 1, peaks: [0.5, 1] });
    expect(() => accumulator.finish()).toThrow("already finished");
    expect(() => accumulator.add(new Float32Array([1]), 4)).toThrow(
      "already finished",
    );
  });

  it("consumes chunks immediately so their PCM buffers can be reused", () => {
    const accumulator = createWaveformAccumulator(4, 4, 2);
    const chunk = new Float32Array([1, -2]);
    accumulator.add(chunk, 0);
    chunk.set([3, -4]);
    accumulator.add(chunk, 2);
    chunk.fill(100);
    expect(accumulator.finish()).toEqual({ duration: 1, peaks: [0.5, 1] });
  });
});
