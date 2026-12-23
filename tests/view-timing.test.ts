import { describe, expect, it } from "vitest";
import { hasteOf, inTurns, lastingOf, toSpeech } from "../src/lib/view-timing";

const every = (step: number, end: number) =>
  Array.from({ length: Math.round(end / step) + 1 }, (_, index) => ({
    time: index * step,
  }));

describe("for how long a moment counts", () => {
  it("is half of the way to the moments next to it", () => {
    const times = [0, 0.2, 0.4, 0.8].map((time) => ({ time }));
    const lasting = lastingOf(times);
    [0.1, 0.2, 0.3, 0.2].forEach((seconds, index) =>
      expect(lasting[index]).toBeCloseTo(seconds, 9),
    );
  });

  it("is short, even if nothing is known for a while", () => {
    expect(lastingOf([{ time: 0 }, { time: 60 }])).toEqual([0.5, 0.5]);
    expect(lastingOf([{ time: 3 }])).toEqual([0]);
    expect(lastingOf([])).toEqual([]);
  });
});

describe("what haste costs", () => {
  const price = { cost: 3, seconds: 3 };

  it("is less from moment to moment", () => {
    const costs = hasteOf(every(0.5, 60), price);
    expect(costs).toHaveLength(6);
    [3, 2.5, 2, 1.5, 1, 0.5].forEach((cost, age) =>
      expect(costs[age]).toBeCloseTo(cost, 9),
    );
  });

  it("does not depend on how fast a clip plays", () => {
    // At half the speed, the same looks are twice as far apart.
    expect(hasteOf(every(0.2, 60), price)).toHaveLength(15);
    expect(hasteOf(every(0.4, 60), price)).toHaveLength(8);
    // There are at most so many, however close they are.
    expect(hasteOf(every(0.01, 60), price)).toHaveLength(50);
  });

  it("is nothing without moments", () => {
    expect(hasteOf([], price)).toEqual([]);
    expect(hasteOf([{ time: 2 }], price)).toEqual([]);
  });
});

describe("long stretches of the same", () => {
  const turns = { usual: 12, between: 4 };
  /** From when to when something fits. */
  const stretches = (fits: readonly boolean[]) => {
    const found: [number, number][] = [];
    fits.forEach((fit, second) => {
      if (fit && !fits[second - 1]) found.push([second, second]);
      if (fit) found.at(-1)![1] = second;
    });
    return found;
  };
  const from = (start: number, end: number, all = 120) =>
    every(1, all).map(({ time }) => time >= start && time <= end);

  it("stay if they are not much longer than usual", () => {
    for (const end of [3, 12, 17, 19]) {
      const fits = from(2, end);
      expect(inTurns(every(1, 120), fits, turns)).toEqual(fits);
    }
  });

  it("are divided if they are, into parts of about that length", () => {
    const parts = stretches(inTurns(every(1, 120), from(0, 60), turns));
    expect(parts).toEqual([
      [0, 12],
      [16, 28],
      [32, 44],
      [48, 60],
    ]);
    // Each of them can be a little shorter or longer.
    const others = stretches(inTurns(every(1, 120), from(10, 40), turns));
    expect(others).toEqual([
      [10, 23],
      [27, 40],
    ]);
  });

  it("keep their last moment, however numbers are rounded", () => {
    const moments = every(0.2, 100);
    for (let last = 10; last < moments.length; last++) {
      const fits = moments.map((_, index) => index >= 3 && index <= last);
      expect(inTurns(moments, fits, turns)[last]).toBe(true);
    }
  });

  it("are looked at one by one", () => {
    const fits = every(1, 120).map(
      ({ time }) => (time >= 5 && time <= 10) || (time >= 20 && time <= 80),
    );
    const parts = stretches(inTurns(every(1, 120), fits, turns));
    expect(parts[0]).toEqual([5, 10]);
    expect(parts.length).toBe(5);
    expect(parts.at(-1)![1]).toBe(80);
  });

  it("never become more", () => {
    const none = from(500, 600);
    expect(inTurns(every(1, 120), none, turns)).toEqual(none);
    expect(inTurns([], [], turns)).toEqual([]);
  });
});

describe("a face that comes when a sentence begins", () => {
  type Shown = { time: number; face: boolean };
  const views = (...times: number[]): Shown[] =>
    times.map((time, index) => ({ time, face: index % 2 === 1 }));
  const timesOf = (shown: readonly Shown[], starts: readonly number[]) =>
    toSpeech(shown, starts, ({ face }) => face).map(({ time }) => time);

  it("waits for it a little", () => {
    expect(timesOf(views(0, 10), [10.8])).toEqual([0, 10.700000000000001]);
    expect(timesOf(views(0, 10), [10.1])).toEqual([0, 10]);
    // Not for one that is far away, or that is over.
    expect(timesOf(views(0, 10), [9.5, 11.5])).toEqual([0, 10]);
    expect(timesOf(views(0, 10), [])).toEqual([0, 10]);
  });

  it("goes when the next one begins", () => {
    const [, , back] = timesOf(views(0, 10, 20), [19.4]);
    expect(back).toBeCloseTo(19.3, 9);
    // What comes then has to be there in time.
    expect(timesOf(views(0, 10, 20), [20.5, 18])).toEqual([0, 10, 20]);
  });

  it("takes the closest one", () => {
    const [, first] = timesOf(views(0, 10), [11.1, 10.3, 10.9]);
    expect(first).toBeCloseTo(10.2, 9);
  });

  it("leaves enough time for everything", () => {
    // The face would be gone again after a second and a half.
    expect(timesOf(views(0, 10, 12.6), [11.1])).toEqual([0, 10, 12.6]);
    expect(timesOf(views(0, 10, 12.6), [10.5])[1]).toBeCloseTo(10.4, 9);
    // It has only just come when the next sentence begins.
    expect(timesOf(views(0, 10, 12.5), [11.5])).toEqual([0, 10, 12.5]);
  });

  it("has nothing to do with other changes", () => {
    const shown = [0, 10, 20].map((time) => ({ time, face: false }));
    expect(timesOf(shown, [9.5, 10.5, 19.5, 20.5])).toEqual([0, 10, 20]);
    expect(timesOf([], [1])).toEqual([]);
  });
});
