import { describe, expect, it } from "vitest";
import { MIX_RATE } from "../src/lib/mix-audio";
import {
  beginAt,
  createClock,
  gainFor,
  heardPieces,
  PIECE_FADE,
  placePhrases,
  rangeOf,
  soundOfPiece,
  talkTimes,
  voiceTrack,
} from "../src/lib/voice-takes";
import { pitchAt, takeOf } from "./helpers/takes";

const near = (value: number) => expect.closeTo(value, 6);

describe("the clock of a take", () => {
  it("knows which moment of the clip was seen at any second", () => {
    const clock = createClock(5);
    clock.saw(0.2, 5.1);
    clock.saw(1.2, 6.1);
    // The clip stood still at a cut.
    clock.saw(1.3, 6.1);
    clock.saw(2.3, 7.1);
    expect(clock.at(0.7)).toBeCloseTo(5.6);
    expect(clock.at(1.2)).toBeCloseTo(6.1);
    expect(clock.at(1.25)).toBeCloseTo(6.1);
    expect(clock.at(1.8)).toBeCloseTo(6.6);
  });
  it("goes on before the first and after the last thing it saw", () => {
    const clock = createClock(5);
    clock.saw(0.2, 5.1);
    clock.saw(1.2, 6.1);
    expect(clock.at(0.15)).toBeCloseTo(5.05);
    // Nothing is said for what comes before the take.
    expect(clock.at(0)).toBe(5);
    expect(clock.at(3)).toBeCloseTo(7.9);
  });
  it("runs with the take where nothing was seen", () => {
    const clock = createClock(2.5);
    expect(clock.at(0)).toBe(2.5);
    expect(clock.at(4)).toBe(6.5);
  });
  it("does not go back in time", () => {
    const clock = createClock(0);
    clock.saw(1, 1);
    clock.saw(1, 3);
    clock.saw(0.5, 4);
    clock.saw(2, 2);
    expect(clock.at(1.5)).toBeCloseTo(1.5);
  });
});

describe("placing what was said", () => {
  it("keeps a take in one piece while the clip plays steadily", () => {
    expect(
      placePhrases(
        [
          [0.3, 1],
          [1.5, 2],
          [4, 5],
        ],
        // Clocks are never exactly the same.
        (time) => 10 + time + 0.01 * Math.sin(time),
      ),
    ).toEqual([{ from: 0.3, to: 5, at: near(10.3 + 0.01 * Math.sin(0.3)) }]);
  });
  it("begins anew after every pause that a cut has made longer", () => {
    const at = (time: number) => (time < 1.2 ? time : time - 0.08);
    expect(
      placePhrases(
        [
          [0.3, 1],
          [1.5, 2],
          [2.2, 3],
        ],
        at,
      ),
    ).toEqual([
      { from: 0.3, to: 1, at: 0.3 },
      { from: 1.5, to: 3, at: near(1.42) },
    ]);
  });
  it("never lets two phrases run into each other", () => {
    // The clip stood still for half a second, but the pause was shorter.
    const at = (time: number) => (time < 1.1 ? time : time - 0.5);
    expect(
      placePhrases(
        [
          [0, 1],
          [1.3, 2],
          [2.1, 3],
          [4, 5],
        ],
        at,
      ),
    ).toEqual([
      { from: 0, to: 1, at: 0 },
      // That leaves a short pause, which was a longer one.
      { from: 1.3, to: 2, at: near(1.15) },
      // A pause that was shorter stays as it is.
      { from: 2.1, to: 3, at: near(1.95) },
      // Now there is room to catch up.
      { from: 4, to: 5, at: near(3.5) },
    ]);
  });
  it("starts with the clip at the earliest", () => {
    expect(placePhrases([[0.1, 1]], (time) => time - 0.4)).toEqual([
      { from: 0.1, to: 1, at: 0 },
    ]);
    expect(placePhrases([[0.1, 1]], (time) => time + 2, 3)[0].at).toBe(3);
  });
});

describe("moving a take", () => {
  const take = takeOf([
    [0.5, 1],
    [2, 3],
  ]);
  it("knows from when to when somebody talks", () => {
    expect(rangeOf(take)).toEqual([0.5, 3]);
  });
  it("takes all of its phrases along", () => {
    const late = takeOf(
      [
        [0.5, 1],
        [2, 3],
      ],
      { at: (time) => (time < 1.5 ? time : time - 0.2) },
    );
    const moved = beginAt(late, 4, 20);
    expect(moved.phrases).toEqual([
      { from: 0.5, to: 1, at: 4 },
      { from: 2, to: 3, at: near(5.3) },
    ]);
    // Whoever listens to it has nothing to decode again.
    expect(moved.samples).toBe(late.samples);
  });
  it("stays in the clip", () => {
    expect(rangeOf(beginAt(take, -3, 20))[0]).toBe(0);
    expect(rangeOf(beginAt(take, 30, 20))[0]).toBeCloseTo(19.8);
    expect(rangeOf(beginAt(take, 30, 0.1))[0]).toBe(0);
  });
});

describe("what is heard of some takes", () => {
  const place = (pieces: ReturnType<typeof heardPieces>) =>
    pieces.map(({ take, from, at, until }) => [take.id, from, at, until]);

  it("is a little more than the words of each", () => {
    const take = takeOf([[0.5, 2]], { begins: 3, seconds: 2.1 });
    expect(place(heardPieces([take], 20))).toEqual([
      // Its end comes before the usual rest is over.
      ["take", near(0.3), near(3.3), near(5.1)],
    ]);
  });
  it("ends with the clip, and begins with it", () => {
    const take = takeOf([[0.1, 2]], { begins: 0 });
    expect(place(heardPieces([take], 1.5))).toEqual([["take", 0, 0, 1.5]]);
  });
  it("shares the pause between two phrases", () => {
    const take = takeOf(
      [
        [0.5, 1],
        [1.6, 2],
      ],
      { at: (time) => (time < 1.2 ? time : time - 0.2) },
    );
    const [one, two] = heardPieces([take], 20);
    expect(one.until).toBeCloseTo(1.2 + PIECE_FADE / 2);
    expect(two.at).toBeCloseTo(1.2 - PIECE_FADE / 2);
    // What is heard then was recorded just before the second phrase.
    expect(two.from).toBeCloseTo(1.4 - PIECE_FADE / 2);
  });
  it("never says the same twice where the clip has a longer pause", () => {
    // The clip went ahead by a second while somebody took a breath.
    const take = takeOf(
      [
        [0.5, 1],
        [1.1, 2],
      ],
      { at: (time) => (time < 1.05 ? time : time + 1) },
    );
    const [one, two] = heardPieces([take], 20);
    // Neither of them has more than what was between both.
    expect([one.from, one.until]).toEqual([near(0.3), near(1.1)]);
    expect([two.from, two.at]).toEqual([near(1), near(2)]);
  });
  it("begins with the take if that begins with a word", () => {
    const take = takeOf([[0.1, 1]], { begins: 3 });
    expect(place(heardPieces([take], 20))).toEqual([["take", 0, 3, near(4.2)]]);
  });
  it("is the later take where two of them talk", () => {
    const first = takeOf([[0, 10]], { id: "first" });
    const second = takeOf([[1, 2]], { id: "second", begins: 3 });
    expect(place(heardPieces([first, second], 20))).toEqual([
      ["first", 0, 0, near(3.8)],
      ["second", near(0.8), near(3.8), near(5.2)],
      ["first", near(5.2), near(5.2), near(10.2)],
    ]);
    expect(place(heardPieces([second, first], 20))).toEqual([
      ["first", 0, 0, near(10.2)],
    ]);
  });
  it("leaves no crumbs of the one before", () => {
    const first = takeOf([[1, 4]], { id: "first" });
    const second = takeOf([[0, 3]], { id: "second", begins: 1.01 });
    expect(place(heardPieces([first, second], 20)).map(([id]) => id)).toEqual([
      "second",
    ]);
  });
  it("says when somebody talks in it", () => {
    const first = takeOf(
      [
        [0, 2],
        [5, 6],
      ],
      { id: "first" },
    );
    const second = takeOf([[0.5, 1]], { id: "second", begins: 1 });
    expect(talkTimes(heardPieces([first, second], 5.5))).toEqual([
      [0, near(1.3)],
      [near(1.5), near(2)],
      [near(5), near(5.5)],
    ]);
  });
});

describe("the voice of a clip", () => {
  it("is where it was said, as loud as wanted, without a click", () => {
    const take = takeOf([[0.5, 2]], { begins: 3, loudness: -20, level: 0.1 });
    const track = voiceTrack(heardPieces([take], 8), 8, -14);
    expect(track).toHaveLength(8 * MIX_RATE);
    // 6 dB more
    expect(pitchAt(track, 1000, 3.6, 4.9)).toBeCloseTo(0.2, 2);
    expect(pitchAt(track, 1000, 0, 3.4)).toBeLessThan(1e-4);
    expect(pitchAt(track, 1000, 5.1, 8)).toBeLessThan(1e-4);
    expect(track.indexOf(track.find((value) => value !== 0)!)).toBeCloseTo(
      3.5 * MIX_RATE,
      -1,
    );
  });
  it("is as loud as one voice where two pieces meet", () => {
    // The pause between them is no silence, but a room that hums.
    const take = takeOf(
      [
        [0.5, 1],
        [1.6, 2],
      ],
      { at: (time) => (time < 1.2 ? time : time - 0.2) },
    );
    take.samples.fill(0.05);
    const pieces = heardPieces([take], 3);
    const track = voiceTrack(pieces, 3, take.loudness);
    const joint = Math.round(1.2 * MIX_RATE);
    for (let index = joint - 480; index < joint + 480; index++) {
      expect(track[index]).toBeGreaterThan(0.049);
      expect(track[index]).toBeLessThan(0.0708);
    }
    const [one] = pieces.map((piece) => soundOfPiece({ ...piece, ...take }));
    expect(one[0]).toBeLessThan(0.001);
    expect(one.at(-1)).toBeLessThan(0.001);
    expect(one[one.length >> 1]).toBeCloseTo(0.05, 6);
  });
  it("is not made much louder than it can bear", () => {
    expect(gainFor({ loudness: -20 }, -14)).toBeCloseTo(2, 1);
    expect(gainFor({ loudness: -80 }, -14)).toBeCloseTo(31.6, 1);
  });
});
