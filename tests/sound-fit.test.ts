import { describe, expect, it } from "vitest";
import { fitSounds, type Fit } from "../src/lib/sound-fit";
import { createMarks, type Marks } from "../src/lib/sound-marks";
import { SOUND_RATE } from "../src/lib/waveform";
import {
  between,
  byClock,
  fromAfar,
  inARow,
  talk,
} from "./fixtures/made-up-talk";

const marksOf = (sound: Float32Array): Marks => {
  const marks = createMarks(sound.length / SOUND_RATE);
  marks.add(sound);
  return marks.finish();
};
const fitted = (
  video: Float32Array,
  recording: Float32Array,
  breaks?: number[],
) => fitSounds(marksOf(video), marksOf(recording), breaks);

/** Where the recording has a moment of the video. */
const placeIn = (fits: readonly Fit[], time: number) => {
  const fit = fits.find(({ start, end }) => time >= start && time <= end);
  return fit && fit.from + (time - fit.start) * fit.pace;
};
/** Everybody hears a voice well that is this much off. */
const EXACT = 0.02;
const expectAt = (fits: readonly Fit[], time: number, place: number) => {
  const found = placeIn(fits, time);
  expect(found).toBeDefined();
  expect(Math.abs(found! - place)).toBeLessThan(EXACT);
};

/** What happens in front of a camera. */
const scene = talk(130, 3);

describe("a recording that goes on all the time", () => {
  it("is found wherever it began, with its own clock", () => {
    const pace = 1.00008;
    const video = fromAfar(between(scene, 20, 110));
    const recording = byClock(scene, { from: 7.3, pace, seconds: 118 });
    const fits = fitted(video, recording);
    expect(fits).toHaveLength(1);
    const [{ start, end }] = fits;
    expect(start).toBeCloseTo(0, 1);
    expect(end).toBeCloseTo(90, 1);
    for (const time of [0.5, 30, 60, 89.5])
      expectAt(fits, time, (20 + time - 7.3) * pace);
  });

  it("may begin later, and end earlier", () => {
    const video = fromAfar(between(scene, 0, 90));
    const fits = fitted(video, between(scene, 21.7, 64));
    expect(fits).toHaveLength(1);
    const [{ start, end, from }] = fits;
    expect(start).toBeCloseTo(21.7, 0);
    expect(end).toBeCloseTo(64, 0);
    // Nothing comes before the first moment of it, or after the last one.
    expect(from).toBeGreaterThanOrEqual(0);
    expect(placeIn(fits, end)).toBeLessThan(64 - 21.7 + 0.1);
    expectAt(fits, 40, 40 - 21.7);
  });

  it("is found by a video that is much shorter", () => {
    const fits = fitted(fromAfar(between(scene, 81, 93)), scene);
    expect(fits).toHaveLength(1);
    expectAt(fits, 6, 87);
    expect(fits[0].end - fits[0].start).toBeGreaterThan(11);
  });
});

describe("a recording and a video that do not go on together", () => {
  it("are found again after the recorder was off", () => {
    const video = fromAfar(between(scene, 0, 100));
    const recording = inARow(between(scene, 5, 40), between(scene, 52, 100));
    const fits = fitted(video, recording);
    expect(fits).toHaveLength(2);
    const [first, second] = fits;
    expect(first.start).toBeCloseTo(5, 0);
    expect(first.end).toBeCloseTo(40, 0);
    expect(second.start).toBeCloseTo(52, 0);
    expect(second.end).toBeCloseTo(100, 0);
    expectAt(fits, 20, 15);
    expectAt(fits, 80, 63);
  });

  it("are found for every take of a video", () => {
    const takes = [
      [4, 30],
      [41, 52],
      [70, 118],
    ];
    const video = inARow(
      ...takes.map(([from, to]) => fromAfar(between(scene, from, to))),
    );
    for (const breaks of [undefined, [26, 37]]) {
      const fits = fitted(video, scene, breaks);
      expect(fits).toHaveLength(3);
      expectAt(fits, 13, 17);
      expectAt(fits, 32, 47);
      expectAt(fits, 60, 93);
      for (const [index, edge] of [26, 37].entries()) {
        expect(Math.abs(fits[index].end - edge)).toBeLessThan(0.5);
        expect(Math.abs(fits[index + 1].start - edge)).toBeLessThan(0.5);
      }
    }
  });
});

describe("what does not belong together", () => {
  it("is not found anywhere", () => {
    expect(fitted(fromAfar(talk(60, 11)), talk(70, 12))).toEqual([]);
    expect(fitted(new Float32Array(20 * SOUND_RATE), talk(30))).toEqual([]);
    expect(fitted(talk(30), new Float32Array(20 * SOUND_RATE))).toEqual([]);
  });
  it("is not looked for if it is too short to be known again", () => {
    expect(fitted(between(scene, 10, 12.5), scene)).toEqual([]);
    expect(fitted(scene, between(scene, 10, 12.5))).toEqual([]);
    expect(fitted(new Float32Array(0), scene)).toEqual([]);
  });
  it("leaves those stretches out that nobody has recorded", () => {
    const video = inARow(
      fromAfar(between(scene, 0, 45)),
      fromAfar(talk(40, 21)),
    );
    const fits = fitted(video, scene);
    expect(fits).toHaveLength(1);
    expect(fits[0].end).toBeCloseTo(45, 0);
    expectAt(fits, 30, 30);
  });
  it("is not taken for the same because of a few words", () => {
    // Somebody says something in both that takes four seconds of a minute.
    const other = talk(60, 31);
    const video = inARow(
      between(other, 0, 30),
      between(scene, 50, 54),
      between(other, 30, 60),
    );
    expect(fitted(fromAfar(video), scene)).toEqual([]);
  });
});
