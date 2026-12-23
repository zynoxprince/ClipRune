import { describe, expect, it } from "vitest";
import { GAIN_STEP } from "../src/lib/sound-mix";
import { heardPieces } from "../src/lib/voice-takes";
import { ownWave, voiceWave } from "../src/lib/voice-wave";
import { takeOf } from "./helpers/takes";

describe("what is seen of a clip's own sound", () => {
  /** Twenty seconds that get louder with every one of them. */
  const waveform = {
    peaks: Array.from({ length: 20 }, (_, index) => (index + 1) / 20),
    duration: 20,
  };

  it("is what the clip plays, one step after the other", () => {
    const clip = { start: 4, end: 10 };
    expect(ownWave(clip, waveform, 6)).toEqual([
      0.25, 0.3, 0.35, 0.4, 0.45, 0.5,
    ]);
    // One step can show several of them, or several steps show one.
    expect(ownWave(clip, waveform, 2)).toEqual([0.35, 0.5]);
    expect(ownWave(clip, waveform, 12)).toEqual(
      [5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10].map((peak) => peak / 20),
    );
  });

  it("leaves out what was cut, and is shorter in a faster clip", () => {
    const clip = {
      ...{ start: 4, end: 10 },
      cuts: [{ kind: "manual" as const, start: 5, end: 8 }],
    };
    expect(ownWave(clip, waveform, 3)).toEqual([0.25, 0.45, 0.5]);
    expect(ownWave({ start: 4, end: 10, speed: 2 }, waveform, 3)).toEqual([
      0.3, 0.4, 0.5,
    ]);
  });

  it("shows what is left of it", () => {
    const gains = Float32Array.from(
      { length: 6 / GAIN_STEP + 1 },
      (_, index) => (index * GAIN_STEP < 3 ? 0.5 : 0),
    );
    expect(ownWave({ start: 4, end: 10 }, waveform, 6, gains)).toEqual([
      0.125, 0.15, 0.175, 0, 0, 0,
    ]);
  });

  it("can do without anything to show", () => {
    const clip = { start: 0, end: 5 };
    expect(ownWave(clip, { peaks: [], duration: 5 }, 2)).toEqual([0, 0]);
    // A source can be a little longer than what is known about it.
    expect(
      ownWave({ start: 19, end: 21 }, waveform, 2).map(Number.isFinite),
    ).toEqual([true, true]);
  });
});

describe("what is seen of a voice", () => {
  it("is where somebody says something, as loud as the loudest of it", () => {
    const take = takeOf([[0.5, 1.5]], { begins: 2, seconds: 3, level: 0.2 });
    const wave = voiceWave(heardPieces([take], 10), 10, 20);
    expect(wave).toHaveLength(20);
    const loud = wave.flatMap((peak, index) => (peak > 0.9 ? [index] : []));
    // From second 2.5 to 3.5 of the clip, in steps of half a second.
    expect(loud).toEqual([5, 6]);
    expect(Math.max(...wave)).toBeCloseTo(1, 5);
    expect(wave.filter((peak) => peak === 0)).toHaveLength(18);
  });

  it("follows every phrase to its own moment", () => {
    // The clip stood still for half a second between both of them.
    const take = takeOf(
      [
        [0, 1],
        [2, 3],
      ],
      { at: (time) => (time < 1.5 ? time : time - 0.5) },
    );
    const wave = voiceWave(heardPieces([take], 4), 4, 8);
    expect(wave.map((peak) => peak > 0.5)).toEqual([
      ...[true, true, false, true],
      ...[true, false, false, false],
    ]);
  });

  it("shows the later one of two that talk at the same time", () => {
    const first = takeOf([[0, 4]], { id: "first", level: 0.4 });
    const later = takeOf([[1, 2]], { id: "later", level: 0.1 });
    const wave = voiceWave(heardPieces([first, later], 4), 4, 4);
    // Each is compared to itself, so a quiet one can be seen as well.
    for (const peak of wave) expect(peak).toBeGreaterThan(0.95);
    expect(voiceWave([], 4, 4)).toEqual([0, 0, 0, 0]);
  });

  it("can do with one that is silent", () => {
    const silent = takeOf([[0, 1]], { level: 0 });
    expect(voiceWave(heardPieces([silent], 2), 2, 2)).toEqual([0, 0]);
  });
});
