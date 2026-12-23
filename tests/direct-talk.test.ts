import { describe, expect, it } from "vitest";
import {
  directTalk,
  type TalkMoment,
  type TalkView,
} from "../src/lib/direct-talk";

type Turn = readonly [who: 0 | 1 | undefined, seconds: number];
/** A talk in which people take turns, looked at five times a second. */
function talk(
  turns: readonly Turn[],
  there: (time: number) => readonly (0 | 1)[] = () => [0, 1],
): TalkMoment[] {
  const moments: TalkMoment[] = [];
  let start = 0;
  for (const [talks, seconds] of turns) {
    for (let look = 0; look < Math.round(seconds * 5); look++) {
      const time = Math.round((start + look / 5) * 1000) / 1000;
      moments.push({ time, talks, there: there(time) });
    }
    start += seconds;
  }
  return moments;
}
/** "both 0", "0 from 8.2", … */
const inShort = (views: readonly TalkView[]) =>
  views.map(({ time, only }) => `${only ?? "both"} from ${time}`);
const shown = (views: readonly TalkView[]) =>
  views.map(({ only }) => only ?? "both");

describe("who is seen when two people talk", () => {
  it("is whoever talks for a while", () => {
    const views = directTalk(
      talk([
        [0, 10],
        [1, 9],
        [0, 12],
      ]),
    );
    expect(inShort(views)).toEqual(["0 from 0", "1 from 10", "0 from 19"]);
  });

  it("is both of them while they talk to each other", () => {
    const quick: Turn[] = [
      [0, 2],
      [1, 1.4],
      [0, 1.8],
      [1, 2.2],
      [0, 1.2],
      [1, 2],
    ];
    expect(directTalk(talk(quick))).toEqual([{ time: 0 }]);
    const views = directTalk(talk([[0, 12], ...quick, [0, 12]]));
    expect(shown(views)).toEqual([0, "both", 0]);
    expect(views[1].time).toBeCloseTo(14, 0);
  });

  it("does not change for a word in between", () => {
    const views = directTalk(
      talk([
        [0, 6],
        [1, 0.6],
        [0, 6],
      ]),
    );
    expect(views).toEqual([{ time: 0, only: 0 }]);
  });

  it("does not change while nobody says anything", () => {
    const views = directTalk(
      talk([
        [1, 6],
        [undefined, 5],
        [1, 6],
      ]),
    );
    expect(views).toEqual([{ time: 0, only: 1 }]);
    expect(directTalk(talk([[undefined, 30]]))).toEqual([{ time: 0 }]);
  });

  it("is both of them again when somebody talks for very long", () => {
    const views = directTalk(talk([[1, 60]]));
    expect(shown(views)).toEqual([1, "both", 1, "both", 1, "both", 1]);
    views.forEach(({ time }, index) => {
      const seconds = (views[index + 1]?.time ?? 60) - time;
      expect(seconds).toBeGreaterThan(index % 2 ? 3 : 11);
      expect(seconds).toBeLessThan(index % 2 ? 4 : 16);
    });
  });

  it("is never somebody who is not there", () => {
    const gone = (time: number) =>
      time >= 5 && time < 15 ? ([1] as const) : ([0, 1] as const);
    const views = directTalk(talk([[0, 30]], gone));
    for (const { time } of talk([[0, 30]]).filter(
      ({ time }) => time >= 5 && time < 15,
    ))
      expect(views.findLast((view) => view.time <= time)!.only).not.toBe(0);
    expect(views.at(-1)!.only).toBe(0);
    expect(directTalk(talk([[0, 30]], () => []))).toEqual([{ time: 0 }]);
  });

  it("changes right before somebody begins to speak", () => {
    const moments = talk([
      [0, 10],
      [1, 10],
    ]);
    const second = (starts: readonly number[]) =>
      directTalk(moments, starts)[1].time;
    // Lips are only seen to move after a while.
    expect(second([0.3, 9.6, 13])).toBeCloseTo(9.5, 9);
    expect(second([10.4])).toBeCloseTo(10.3, 9);
    expect(second([9.6, 10.2])).toBeCloseTo(10.1, 9);
    expect(second([8, 11])).toBe(10);
  });

  it("gives everybody time, wherever they begin", () => {
    // Two turns that hardly are worth it, and one beginning for all of them.
    const moments = talk([
      [0, 8],
      [1, 5],
      [0, 8],
    ]);
    const views = directTalk(moments, [8.4, 12.9]);
    expect(views.length).toBeGreaterThan(1);
    views.slice(1).forEach(({ time }, index) => {
      expect(time - views[index].time).toBeGreaterThanOrEqual(1);
    });
    // Both changes could go with a beginning, but not with these two.
    const answer = talk([
      [0, 10],
      [1, 2.2],
      [0, 10],
    ]);
    expect(inShort(directTalk(answer))).toEqual([
      "0 from 0",
      "1 from 10",
      "0 from 12.2",
    ]);
    const [, begins, ends] = directTalk(answer, [10.7, 11.5]);
    expect(begins.time).toBeCloseTo(10.6, 9);
    expect(ends.time).toBe(12.2);
  });

  it("is calmer if somebody wants that", () => {
    const turns = Array.from({ length: 30 }, (_, turn): Turn => [
      (turn % 2) as 0 | 1,
      3 + ((turn * 7) % 5),
    ]);
    const counts = [1, 1.6, 4, 1000].map(
      (calm) => directTalk(talk(turns), [], calm).length,
    );
    expect(counts[0]).toBeGreaterThan(10);
    expect(counts.toSorted((a, b) => b - a)).toEqual(counts);
    expect(counts.at(-1)).toBe(1);
  });

  it("is as calm with somebody who talks for hours", () => {
    const lecture = talk([[0, 2 * 3600]]);
    const counts = [1, 2, 4, 1000].map(
      (calm) => directTalk(lecture, [], calm).length,
    );
    expect(counts[0]).toBeGreaterThan(700);
    expect(counts.toSorted((a, b) => b - a)).toEqual(counts);
    expect(counts.at(-1)).toBe(1);
  });

  it("does not need any moments", () => {
    expect(directTalk([])).toEqual([]);
  });
});
