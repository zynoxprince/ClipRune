import { describe, expect, it } from "vitest";
import { fitSounds, type Fit } from "../src/lib/sound-fit";
import { createTraits, type Traits } from "../src/lib/sound-traits";
import { SOUND_RATE } from "../src/lib/waveform";
import {
  between,
  byClock,
  fromAfar,
  inARow,
  talk,
} from "./fixtures/made-up-talk";

const traitsOf = (sound: Float32Array): Traits => {
  const traits = createTraits(sound.length / SOUND_RATE);
  traits.add(sound);
  return traits.finish();
};
const fitted = (
  video: Float32Array,
  recording: Float32Array,
  breaks?: number[],
) => fitSounds(traitsOf(video), traitsOf(recording), breaks);

/** Where the recording has a moment of the video. */
const placeIn = (fits: readonly Fit[], time: number) => {
  const fit = fits.find(({ start, end }) => time >= start && time <= end);
  return fit && fit.from + (time - fit.start) * fit.pace;
};
/** Everybody hears a voice well that is this much off. */
const EXACT = 0.02;
/** Where something ends is known less well, as it may be between two words. */
const NEARLY = 0.5;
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

  it("stays in step with a clock that is far off", () => {
    // One second in an hour is much, but there are such recorders.
    const pace = 1.0003;
    const video = between(scene, 20, 110);
    const recording = byClock(scene, { from: 7.3, pace, seconds: 118 });
    const fits = fitted(video, recording);
    expect(fits).toHaveLength(1);
    for (const time of [0.5, 45, 89.5])
      expect(
        Math.abs(placeIn(fits, time)! - (20 + time - 7.3) * pace),
      ).toBeLessThan(0.008);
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

  it("is found by its waves where little else is heard", () => {
    // Four seconds in a noisy place could be anywhere, going by when something
    // gets louder.
    const video = fromAfar(between(scene, 81, 85), { noise: 0.05 });
    expect(fitted(video, scene)).toEqual([
      expect.objectContaining({ start: 0, end: 4 }),
    ]);
    expect(Math.abs(fitted(video, scene)[0].from - 81)).toBeLessThan(0.0005);
  });
});

describe("a recording and a video that do not go on together", () => {
  it("are found again after the recorder was off", () => {
    const video = fromAfar(between(scene, 0, 100));
    const recording = inARow(between(scene, 5, 40), between(scene, 52, 100));
    const fits = fitted(video, recording);
    expect(fits).toHaveLength(2);
    const edges = fits.flatMap(({ start, end }) => [start, end]);
    for (const [index, edge] of [5, 40, 52, 100].entries())
      expect(Math.abs(edges[index] - edge)).toBeLessThan(NEARLY);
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
    // Somebody may also say where all of it begins and ends, or nearly so.
    for (const breaks of [undefined, [26, 37], [0, 26, 37, 85.004]]) {
      const fits = fitted(video, scene, breaks);
      expect(fits).toHaveLength(3);
      expectAt(fits, 13, 17);
      expectAt(fits, 32, 47);
      expectAt(fits, 60, 93);
      for (const [index, edge] of [26, 37].entries()) {
        expect(Math.abs(fits[index].end - edge)).toBeLessThan(NEARLY);
        expect(Math.abs(fits[index + 1].start - edge)).toBeLessThan(NEARLY);
      }
    }
  });
});

describe("something that is heard more than once", () => {
  const jingle = talk(8, 77);

  it("is nowhere if nothing tells which of them it is", () => {
    const short = between(jingle, 0, 4);
    const video = fromAfar(short, { noise: 0.05 });
    const [before, after] = [between(scene, 0, 30), between(scene, 30, 60)];
    const [fit] = fitted(video, inARow(before, short, after));
    expect(fit.from).toBeCloseTo(30, 3);
    expect(fitted(video, inARow(before, short, after, short))).toEqual([]);
  });

  it("is only found where it can be, as nobody can go back", () => {
    // The recorder has it from the beginning, and the camera only the second
    // one, while the recorder was off.
    const played = inARow(jingle, between(scene, 0, 40), jingle);
    const video = inARow(between(played, 8, 56), between(scene, 40, 80));
    const recording = inARow(between(played, 0, 48), between(scene, 40, 80));
    const fits = fitted(fromAfar(video), recording);
    expect(fits).toHaveLength(2);
    expectAt(fits, 20, 28);
    expectAt(fits, 70, 70);
    expect(placeIn(fits, 44)).toBeUndefined();
  });

  it("does not make the same thing of two recordings", () => {
    const [video, recording] = [41, 41_000].map((seed, index) => {
      const own = talk(100, seed);
      own.set(jingle, (30 + 25 * index) * SOUND_RATE);
      return own;
    });
    expect(fitted(video, recording)).toEqual([]);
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
