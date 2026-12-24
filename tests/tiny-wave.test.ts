import { describe, expect, it } from "vitest";
import { createBandPass } from "../src/lib/band-pass";
import {
  createTinyWave,
  HEARD_BAND,
  readTinyWave,
  TINY_RATE,
  type TinyWave,
} from "../src/lib/tiny-wave";
import { SOUND_RATE } from "../src/lib/waveform";
import { talk } from "./fixtures/made-up-talk";
import { mixed, noise } from "./fixtures/noisy-voice";

const tinyWaveOf = (
  sound: Float32Array,
  seconds = sound.length / SOUND_RATE,
) => {
  const wave = createTinyWave(seconds);
  wave.add(sound);
  return wave.finish();
};
const read = (wave: TinyWave, first: number, count: number) => {
  // Whatever was in there before has to go.
  const samples = new Float64Array(count).fill(7);
  readTinyWave(wave, first, samples);
  return samples;
};

describe("a wave in little memory", () => {
  // A place that is never quite silent
  const sound = mixed(talk(4), noise(4, 0.001, { rate: SOUND_RATE }));
  const wave = tinyWaveOf(sound);

  it("is nearly the same as all of it", () => {
    const band = new Float64Array(sound.length);
    createBandPass(...HEARD_BAND)(sound, band);
    let [both, one, other] = [0, 0, 0];
    for (const [index, value] of read(wave, 0, 4 * TINY_RATE).entries()) {
      const at = (index * SOUND_RATE) / TINY_RATE;
      const change = band[at] - (band[at - 1] ?? 0);
      both += value * change;
      one += value ** 2;
      other += change ** 2;
    }
    expect(both / Math.sqrt(one * other)).toBeGreaterThan(0.9);
    // It may be somewhat quieter, but not here more than there.
    expect(Math.sqrt(one / other)).toBeGreaterThan(0.7);
  });

  it("needs 4 KB for every second", () => {
    expect(wave.codes.byteLength + wave.steps.byteLength).toBe(16_000);
  });

  it("only gets louder or quieter with a sound", () => {
    const quiet = tinyWaveOf(sound.map((value) => value / 16));
    expect(quiet.codes).toEqual(wave.codes);
    expect(quiet.steps).toEqual(wave.steps.map((step) => step / 16));
  });

  it("is the same however a sound comes in", () => {
    const parts = createTinyWave(4);
    for (let at = 0, size = 1; at < sound.length; at += size, size += 377)
      parts.add(sound.subarray(at, at + size));
    expect(parts.finish()).toEqual(wave);
  });

  it("can be read from anywhere, with silence around it", () => {
    const all = read(wave, 0, 4 * TINY_RATE);
    expect(read(wave, 1003, 500)).toEqual(all.slice(1003, 1503));
    expect(read(wave, -100, 200)).toEqual(
      Float64Array.of(...Array(100).fill(0), ...all.slice(0, 100)),
    );
    expect(read(wave, 4 * TINY_RATE - 100, 200)).toEqual(
      Float64Array.of(...all.slice(-100), ...Array(100).fill(0)),
    );
    for (const nowhere of [-1000, 5 * TINY_RATE])
      expect(read(wave, nowhere, 200)).toEqual(new Float64Array(200));
  });

  it("is silent where nothing is heard", () => {
    const silence = read(tinyWaveOf(new Float32Array(SOUND_RATE)), 0, 5000);
    expect(silence.every((value) => Math.abs(value) === 0)).toBe(true);
    // Whoever asks for more than there is gets silence as well.
    const longer = read(tinyWaveOf(sound, 6), 4 * TINY_RATE, 5000);
    expect(longer.every((value) => value === 0)).toBe(true);
    // One that is longer than expected does no harm.
    expect(tinyWaveOf(sound, 2).steps).toEqual(wave.steps.slice(0, 1000));
  });
});
