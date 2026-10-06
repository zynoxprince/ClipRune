import { expect, it } from "vitest";
import { buildWaveform } from "../src/lib/waveform";
import { projectSchema } from "../src/lib/storage";
import { demoProject } from "../src/lib/demo";
it("preserves transient peaks and silence with relative normalization", () => {
  const samples = new Float32Array([0, 0, 0.25, -0.5, 0, 0, 1, 0]);
  expect(buildWaveform(samples, 4, 4)).toEqual({
    duration: 2,
    peaks: [0, 0.5, 0, 1],
  });
  expect(buildWaveform(new Float32Array(8), 4, 4).peaks).toEqual([0, 0, 0, 0]);
});
it("handles short clips, invalid samples and all tail samples without oversized envelopes", () => {
  expect(
    buildWaveform(new Float32Array([NaN, Infinity, -0.3]), 3, 500).peaks,
  ).toEqual([0, 0, 1]);
  expect(buildWaveform(new Float32Array([0, 0, 0, 0, 1]), 5, 2).peaks).toEqual([
    0, 1,
  ]);
  expect(() => buildWaveform(new Float32Array())).toThrow("No decodable audio");
  expect(
    buildWaveform(new Float32Array(10000), 16000, 10000).peaks.length,
  ).toBe(4096);
});
it("includes the envelope in portable projects and rejects corrupt amplitudes", () => {
  const project = {
    ...demoProject(),
    waveform: { duration: 72, peaks: [0, 0.5, 1] },
  };
  expect(
    projectSchema.parse(JSON.parse(JSON.stringify(project))).waveform,
  ).toEqual(project.waveform);
  expect(
    projectSchema.safeParse({
      ...project,
      waveform: { duration: 72, peaks: [2] },
    }).success,
  ).toBe(false);
});
