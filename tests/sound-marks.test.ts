import { describe, expect, it } from "vitest";
import { createMarks, MARK_RATE, smoothed } from "../src/lib/sound-marks";
import { SOUND_RATE } from "../src/lib/waveform";
import { talk } from "./fixtures/made-up-talk";
import { noise } from "./fixtures/noisy-voice";

const marksOf = (sound: Float32Array, seconds = sound.length / SOUND_RATE) => {
  const marks = createMarks(seconds);
  marks.add(sound);
  return marks.finish().bands;
};
/** Where the highest value of a list is, and how high it is. */
const top = (marks: Float32Array) => {
  const most = marks.reduce((best, value) => Math.max(best, value), -Infinity);
  return { most, time: marks.indexOf(most) / MARK_RATE };
};

describe("the marks of a sound", () => {
  it("are where something begins, for pitches of its kind", () => {
    // Tones that go on until the end, in a room that is never quite silent
    const tones = [
      [700, 1],
      [2600, 2],
    ];
    const sound = noise(3, 0.003, { rate: SOUND_RATE }).map((value, at) =>
      tones.reduce((sum, [pitch, start]) => {
        const since = at / SOUND_RATE - start;
        const level = Math.min(0.1, Math.max(0, 10 * since));
        return sum + level * Math.sin(2 * Math.PI * pitch * since);
      }, value),
    );
    const bands = marksOf(sound);
    expect(bands).toHaveLength(5);
    for (const [band, time] of [
      [1, 1],
      [3, 2],
    ]) {
      expect(bands[band]).toHaveLength(3 * MARK_RATE);
      expect(Math.abs(top(bands[band]).time - time)).toBeLessThan(0.02);
    }
    // While a tone only goes on, nothing begins.
    const [from, to] = [1.1, 1.9].map((time) => time * MARK_RATE);
    expect(top(bands[1].subarray(from, to)).most).toBeLessThan(
      top(bands[1]).most / 10,
    );
  });

  it("do not depend on how loud a sound is", () => {
    const sound = talk(6);
    const loud = marksOf(sound);
    const quiet = marksOf(sound.map((value) => value / 20));
    for (const [band, marks] of loud.entries()) {
      let [both, one, other] = [0, 0, 0];
      for (const [at, value] of marks.entries()) {
        both += value * quiet[band][at];
        one += value ** 2;
        other += quiet[band][at] ** 2;
      }
      expect(both / Math.sqrt(one * other)).toBeGreaterThan(0.9);
    }
  });

  it("speak for and against a place alike", () => {
    for (const marks of marksOf(talk(20))) {
      const mean = marks.reduce((sum, value) => sum + value, 0) / marks.length;
      const squares = marks.reduce((sum, value) => sum + value ** 2, 0);
      expect(Math.abs(mean)).toBeLessThan(
        0.02 * Math.sqrt(squares / marks.length),
      );
    }
  });

  it("are the same however a sound comes in", () => {
    const sound = talk(3);
    const marks = createMarks(3);
    for (let at = 0, size = 1; at < sound.length; at += size, size += 377)
      marks.add(sound.subarray(at, at + size));
    expect(marks.finish().bands).toEqual(marksOf(sound));
  });

  it("are as many as the sound should be long", () => {
    const sound = talk(2);
    for (const band of marksOf(sound, 1.503)) expect(band).toHaveLength(301);
    // Without anything to hear, nothing begins.
    for (const band of marksOf(new Float32Array(100), 1))
      expect(band).toEqual(new Float32Array(200));
    const longer = marksOf(sound, 4);
    for (const band of longer)
      expect(top(band.subarray(3 * MARK_RATE)).most).toBeLessThanOrEqual(0);
  });
});

describe("means of what is around", () => {
  it("have less to go by at both ends", () => {
    const values = Float32Array.of(6, 0, 3, 9, 0);
    expect([...smoothed(values, 1)]).toEqual([3, 3, 4, 4, 4.5]);
    expect([...smoothed(values, 0)]).toEqual([...values]);
    expect([...smoothed(values, 10)]).toEqual(Array(5).fill(Math.fround(3.6)));
    expect(smoothed(new Float32Array(0), 3)).toHaveLength(0);
  });
});
