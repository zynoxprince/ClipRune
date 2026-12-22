import { describe, expect, it } from "vitest";
import { timeOfLook } from "../src/lib/face-scan";
import type { Look } from "../src/lib/face-tracks";
import {
  joined,
  piecesOf,
  sightsIn,
  stretchesFor,
  unseen,
} from "../src/lib/sights";

describe("the looks that a range needs", () => {
  it("have one on both sides, but none after the end of the video", () => {
    expect(stretchesFor([{ start: 1, end: 2 }], 60)).toEqual([
      { first: 5, last: 10 },
    ]);
    expect(stretchesFor([{ start: 1.05, end: 1.99 }], 60)).toEqual([
      { first: 5, last: 10 },
    ]);
    expect(stretchesFor([{ start: 58, end: 59.5 }], 59.5)).toEqual([
      { first: 290, last: 297 },
    ]);
  });

  it("are counted once where ranges overlap or touch", () => {
    const ranges = [
      { start: 20, end: 30 },
      { start: 0, end: 12 },
      { start: 11, end: 15 },
      { start: 15, end: 16 },
    ];
    expect(stretchesFor(ranges, 60)).toEqual([
      { first: 0, last: 80 },
      { first: 100, last: 150 },
    ]);
  });

  it("are not changed by rounding", () => {
    // 0.1 + 0.2 is a little more than 0.3, and 1.4 * 5 a little less than 7.
    for (let look = 0; look < 3_000; look++) {
      const time = timeOfLook(look);
      for (const near of [time - 1e-9, time, time + 1e-9])
        expect(stretchesFor([{ start: near, end: near }], 9_999)).toEqual([
          { first: look, last: look },
        ]);
    }
  });
});

describe("what is left to look at", () => {
  const wanted = [{ first: 10, last: 40 }];

  it("is everything at first, and nothing in the end", () => {
    expect(unseen(wanted, [])).toEqual(wanted);
    expect(unseen(wanted, wanted)).toEqual([]);
    expect(unseen(wanted, [{ first: 0, last: 90 }])).toEqual([]);
  });

  it("begins and ends with looks that are known", () => {
    // A camera cut right between the two would be missed otherwise.
    const seen = [
      { first: 15, last: 20 },
      { first: 25, last: 30 },
    ];
    expect(unseen(wanted, seen)).toEqual([
      { first: 10, last: 15 },
      { first: 20, last: 25 },
      { first: 30, last: 40 },
    ]);
    expect(unseen(wanted, [{ first: 0, last: 12 }])).toEqual([
      { first: 12, last: 40 },
    ]);
    expect(unseen(wanted, [{ first: 30, last: 99 }])).toEqual([
      { first: 10, last: 30 },
    ]);
  });

  it("does not care about what was seen elsewhere", () => {
    const seen = [
      { first: 0, last: 9 },
      { first: 41, last: 50 },
    ];
    expect(unseen(wanted, seen)).toEqual(wanted);
    expect(unseen([{ first: 7, last: 7 }], seen)).toEqual([]);
    expect(unseen([{ first: 20, last: 20 }], seen)).toEqual([
      { first: 20, last: 20 },
    ]);
  });

  it("is little when seen stretches only touch", () => {
    const seen = [
      { first: 10, last: 20 },
      { first: 20, last: 40 },
    ];
    expect(unseen(wanted, seen)).toEqual([]);
    expect(joined(seen)).toEqual(wanted);
    // Nobody has seen what happens from one of these to the next one.
    expect(
      unseen(wanted, [
        { first: 10, last: 20 },
        { first: 21, last: 40 },
      ]),
    ).toEqual([{ first: 20, last: 21 }]);
  });
});

it("cuts long stretches into pieces that share a look", () => {
  expect(piecesOf([{ first: 5, last: 35 }], 10)).toEqual([
    { first: 5, last: 15 },
    { first: 15, last: 25 },
    { first: 25, last: 35 },
  ]);
  expect(piecesOf([{ first: 5, last: 27 }], 10).at(-1)).toEqual({
    first: 25,
    last: 27,
  });
  const small = [
    { first: 3, last: 3 },
    { first: 8, last: 12 },
  ];
  expect(piecesOf(small, 10)).toEqual(small);
});

describe("what was seen in a range", () => {
  const looks = new Map<number, Look>(
    Array.from({ length: 51 }, (_, number) => {
      const time = timeOfLook(number);
      return [time, { time, faces: [] }];
    }),
  );
  const cuts = new Set([4.1, 2.5, 9]);

  it("is what happens inside of it, in order", () => {
    const [sight] = sightsIn([{ start: 1.05, end: 4.4 }], looks, cuts);
    expect(sight).toMatchObject({ start: 1.05, end: 4.4, cuts: [2.5, 4.1] });
    expect(sight.looks[0].time).toBe(1.2);
    expect(sight.looks.at(-1)?.time).toBe(4.4);
    expect(sight.looks).toHaveLength(17);
  });

  it("leaves out a cut that is where the range begins or ends", () => {
    const [sight] = sightsIn([{ start: 2.5, end: 4.1 }], looks, cuts);
    expect(sight.cuts).toEqual([]);
  });

  it("does not invent what nobody has looked at", () => {
    const [some, none] = sightsIn(
      [
        { start: 9.5, end: 12 },
        { start: 20, end: 21 },
      ],
      looks,
      cuts,
    );
    expect(some.looks.map(({ time }) => time)).toEqual([9.6, 9.8, 10]);
    expect(none.looks).toEqual([]);
  });
});
