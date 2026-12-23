import { describe, expect, it } from "vitest";
import {
  connected,
  momentAfter,
  movedRanges,
  movedTime,
  movesBack,
  movesFor,
  runsOf,
  slicesOf,
} from "../src/lib/moves";

/** Three videos of 4, 3 and 5 seconds. */
const source = {
  parts: [
    { name: "a.mp4", start: 0 },
    { name: "b.mp4", start: 4 },
    { name: "c.mp4", start: 7 },
  ],
  duration: 12,
};
const [A, B, C] = [0, 1, 2];
const fresh = (duration: number) => ({ name: "new.mp4", duration });
const placesOf = ({ places }: ReturnType<typeof movesFor>) =>
  places.map(({ start, end }) => [start, end]);

describe("where the videos of a source go", () => {
  it("knows which piece of the file each of them is", () => {
    expect(slicesOf(source)).toEqual([
      { from: 0, duration: 4 },
      { from: 4, duration: 3 },
      { from: 7, duration: 5 },
    ]);
    expect(slicesOf({ duration: 12 })).toEqual([{ from: 0, duration: 12 }]);
  });

  it("puts them one after the other in the new order", () => {
    const moves = movesFor(source, [C, fresh(2.5), A]);
    expect(placesOf(moves)).toEqual([
      [0, 4.999],
      [5, 7.499],
      [7.5, 11.5],
    ]);
    expect(moves.places.map(({ from }) => from?.start)).toEqual([
      7,
      undefined,
      0,
    ]);
  });

  it("ends where the finished file ends", () => {
    expect(placesOf(movesFor(source, [A, B], 6.98)).at(-1)).toEqual([4, 6.98]);
    // A file that is longer than its parts has silence at its end.
    expect(placesOf(movesFor(source, [A, B], 7.02)).at(-1)).toEqual([4, 7]);
  });

  it("tells when something is seen now", () => {
    const moves = movesFor(source, [C, fresh(2.5), A]);
    expect(momentAfter(moves, 8)).toBe(1);
    expect(momentAfter(moves, 1.25)).toBe(8.75);
    expect(momentAfter(moves, 5)).toBeUndefined();
    // Even the last moment is one of the video that ends there.
    expect(momentAfter(moves, 12)).toBe(4.999);
  });

  it("keeps what reaches into another video inside its own", () => {
    const [second, first] = movesFor(source, [B, A]).places;
    expect(movedTime(second, 3.8)).toBe(0);
    expect(movedTime(second, 7.2)).toBe(2.999);
    expect(movedTime(first, 4.2)).toBe(7);
  });

  it("leaves no traces of its calculations", () => {
    // 4.1 - 4 is 0.09999999999999964 for a computer.
    expect(momentAfter(movesFor(source, [B]), 4.1)).toBe(0.1);
    // Whatever stays where it is stays exactly as it is.
    expect(momentAfter(movesFor(source, [A, C]), 1.23456789)).toBe(1.23456789);
  });

  it("keeps the runs of videos that still follow each other", () => {
    const runs = (order: Parameters<typeof movesFor>[1]) =>
      runsOf(movesFor(source, order)).map((run) =>
        run.map(({ from }) => (from ? from.start : "new")),
      );
    expect(runs([A, B, C])).toEqual([[0, 4, 7]]);
    expect(runs([A, B, fresh(2), C])).toEqual([[0, 4], ["new"], [7]]);
    expect(runs([B, C, A])).toEqual([[4, 7], [0]]);
    expect(runs([A, C])).toEqual([[0], [7]]);
    expect(runs([fresh(1), fresh(1)])).toEqual([["new"], ["new"]]);
  });

  it("follows a stretch through several of them, in one piece if it is one", () => {
    const stretch = { start: 2, end: 9 };
    expect(movedRanges(movesFor(source, [A, B, C]), stretch)).toEqual([
      stretch,
    ]);
    expect(movedRanges(movesFor(source, [A, fresh(2), B, C]), stretch)).toEqual(
      [
        { start: 2, end: 3.999 },
        { start: 6, end: 11 },
      ],
    );
    // Nothing follows the last one, so it is seen to its very end.
    expect(movedRanges(movesFor(source, [C, A]), stretch)).toEqual([
      { start: 0, end: 2 },
      { start: 7, end: 9 },
    ]);
    expect(movedRanges(movesFor(source, [B]), { start: 0, end: 3 })).toEqual(
      [],
    );
    // The gap between two videos is nothing of the one before.
    expect(
      movedRanges(movesFor(source, [B, A]), { start: 3.998, end: 6 }),
    ).toEqual([{ start: 0, end: 2 }]);
  });

  it("finds one piece where only the gap between two videos is", () => {
    expect(
      connected([
        { start: 0, end: 3.999 },
        { start: 4, end: 6 },
        { start: 6.04, end: 7 },
        // What lies inside another one adds nothing to it.
        { start: 6.4, end: 6.8 },
      ]),
    ).toEqual([
      { start: 0, end: 6 },
      { start: 6.04, end: 7 },
    ]);
  });
});

describe("the way back", () => {
  it("leads to where everything was", () => {
    const there = movesFor(source, [C, fresh(2.5), A]);
    const back = movesBack(there);
    expect(back.before).toBe(there.places);
    expect(placesOf(back)).toEqual(
      there.before.map(({ start, end }) => [start, end]),
    );
    for (const time of [0.5, 3.9, 7, 11.9])
      expect(momentAfter(back, momentAfter(there, time)!)).toBeCloseTo(time, 6);
    // What has come in is gone again, and what was left out is new.
    expect(momentAfter(back, 6)).toBeUndefined();
    expect(back.places.map(({ from }) => !!from)).toEqual([true, false, true]);
  });

  it("can be gone in both directions as often as somebody likes", () => {
    const there = movesFor(source, [B, A]);
    const again = movesBack(movesBack(there));
    for (const time of [0, 1.5, 4, 6.5])
      expect(momentAfter(again, time)).toBe(momentAfter(there, time));
    expect(momentAfter(again, 8)).toBeUndefined();
  });
});
