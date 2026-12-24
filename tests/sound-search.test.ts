import { describe, expect, it } from "vitest";
import { createMarks, MARK_RATE, type Marks } from "../src/lib/sound-marks";
import { createSearch, inSteps, limited } from "../src/lib/sound-search";
import { SOUND_RATE } from "../src/lib/waveform";
import { byClock, fromAfar, talk } from "./fixtures/made-up-talk";
import { createDice } from "./fixtures/noisy-voice";

const marksOf = (sound: Float32Array): Marks => {
  const marks = createMarks(sound.length / SOUND_RATE);
  marks.add(sound);
  return marks.finish();
};
const ANYWHERE = { start: -100, end: 1000 };
/** Marks without any sound, because hours of it would take too long. */
const madeUp = (seconds: number, seed = 1): Marks => {
  const dice = createDice(seed);
  return {
    bands: Array.from({ length: 5 }, () =>
      Float32Array.from({ length: seconds * MARK_RATE }, dice),
    ),
  };
};

describe("looking for a stretch of a video", () => {
  const scene = talk(75);
  const video = marksOf(fromAfar(byClock(scene, { from: 40, seconds: 35 })));

  it("finds it in a recording that began long before", () => {
    const recording = marksOf(byClock(scene, { from: 6.25, seconds: 60 }));
    const { find, exactly } = createSearch(video, recording);
    for (const start of [0, 5, 14.5]) {
      const stretch = { start, end: start + 12 };
      const { places, of } = find(stretch, ANYWHERE);
      expect(places[0].offset).toBeCloseTo(33.75, 1);
      expect(places[0].fit).toBeGreaterThan(8);
      // Only one place is right.
      expect(places.length).toBeLessThanOrEqual(3);
      for (const { fit } of places.slice(1))
        expect(fit).toBeLessThan(places[0].fit / 1.5);
      // A video can begin 30 seconds before its recording.
      expect(of).toBe(90 * 50);
      const { offset, weight } = exactly(stretch, places[0].offset);
      // The echoes of a room come later than what they are echoes of.
      expect(offset).toBeGreaterThan(33.735);
      expect(offset).toBeLessThan(33.7502);
      expect(weight).toBeGreaterThan(1);
    }
  });

  it("finds out exactly where it is, between two marks", () => {
    const near = marksOf(byClock(scene, { from: 40, seconds: 35 }));
    for (const from of [6.25, 6.2512, 6.2537]) {
      const recording = marksOf(byClock(scene, { from, seconds: 60 }));
      const { exactly } = createSearch(near, recording);
      const place = 40 - from;
      // It does not have to know that very well.
      for (const roughly of [place - 0.04, place, place + 0.04]) {
        const { offset } = exactly({ start: 3, end: 30 }, roughly);
        expect(Math.abs(offset - place)).toBeLessThan(0.0006);
      }
    }
  });

  it("finds it in one that began later, or ended earlier", () => {
    const recording = marksOf(byClock(scene, { from: 46, seconds: 14 }));
    const { find } = createSearch(video, recording);
    const [first] = find({ start: 0, end: 20 }, ANYWHERE).places;
    expect(first.offset).toBeCloseTo(-6, 1);
    const [last] = find({ start: 12, end: 34 }, ANYWHERE).places;
    expect(last.offset).toBeCloseTo(-6, 1);
  });

  it("only looks where it is told to", () => {
    const recording = marksOf(byClock(scene, { from: 0, seconds: 75 }));
    const { find } = createSearch(video, recording);
    const stretch = { start: 2, end: 12 };
    const offsets = (start: number, end: number) =>
      find(stretch, { start, end }).places.map(({ offset }) => offset);
    // It is there from second 42 to 52.
    expect(offsets(41, 53)[0]).toBeCloseTo(40, 1);
    expect(find(stretch, { start: 41, end: 53 }).of).toBe(101);
    for (const offset of offsets(0, 51)) expect(offset).toBeLessThan(39.1);
    for (const offset of offsets(43, 75)) expect(offset).toBeGreaterThan(40.9);
  });

  it("gives several places, and none of them twice", () => {
    // Somebody says the same again, six seconds later. Between words, and
    // before and after them, a recorder may write nothing but silence.
    const again = talk(6, 8);
    const said = new Float32Array(20 * SOUND_RATE);
    said.set(again, 2 * SOUND_RATE);
    said.set(again, 8 * SOUND_RATE);
    const { find } = createSearch(marksOf(again), marksOf(said));
    const { places } = find({ start: 0, end: 6 }, ANYWHERE);
    const offsets = places.map(({ offset }) => offset).sort((a, b) => a - b);
    expect(offsets).toHaveLength(3);
    for (const [index, offset] of offsets.entries())
      expect(offset - (offsets[index - 1] ?? -1)).toBeGreaterThan(0.2);
    const best = places.slice(0, 2).map(({ offset }) => Math.round(offset));
    expect(best.sort()).toEqual([2, 8]);
  });

  it("finds everything in a recording of any length", () => {
    const recording = madeUp(420);
    const { find } = createSearch(recording, recording);
    for (let start = 0; start < 390; start += 13) {
      const stretch = { start, end: start + 30 };
      // Whoever knows more or less where it is does not get another place.
      for (const room of [ANYWHERE, { start: start - 1, end: start + 31 }]) {
        const { places } = find(stretch, room);
        expect(places[0].offset).toBeCloseTo(0, 5);
        expect(places[0].fit).toBeGreaterThan(50);
      }
      const { places } = find(stretch, { start: start + 40, end: 420 });
      for (const { offset, fit } of places) {
        expect(offset).toBeGreaterThan(39.9);
        expect(fit).toBeLessThan(8);
      }
    }
  });

  it("does not prefer places where more happens", () => {
    // Somebody plays drums for a while, in hours of quiet talk.
    const quiet = madeUp(300, 7);
    const drums = madeUp(300, 70_000);
    const recording: Marks = {
      bands: quiet.bands.map((marks, band) =>
        marks.map((value, at) =>
          at > 200 * MARK_RATE && at < 240 * MARK_RATE
            ? 12 * drums.bands[band][at]
            : value,
        ),
      ),
    };
    const other = madeUp(60, 900);
    const { find } = createSearch(other, recording);
    for (const start of [0, 10, 20, 30]) {
      const { places } = find({ start, end: start + 30 }, ANYWHERE);
      expect(places[0].fit).toBeLessThan(6.5);
    }
  });

  it("finds nothing in silence", () => {
    const silence = marksOf(new Float32Array(30 * SOUND_RATE));
    const stretch = { start: 0, end: 10 };
    expect(createSearch(video, silence).find(stretch, ANYWHERE).places).toEqual(
      [],
    );
    expect(createSearch(silence, video).find(stretch, ANYWHERE).places).toEqual(
      [],
    );
  });
});

describe("marks as they are compared", () => {
  it("are means of four, and never count too much", () => {
    const marks = Float32Array.of(1, 2, 3, 6, 0, 0, 0, 4, 9, 9);
    expect([...inSteps(marks)]).toEqual([3, 1]);
    expect([-9, -3, 0.5, 3, 4].map(limited)).toEqual([-3, -3, 0.5, 3, 3]);
  });
});
