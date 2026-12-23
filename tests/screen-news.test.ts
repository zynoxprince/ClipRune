import { describe, expect, it } from "vitest";
import { COLUMNS, ROWS, type ScreenLook } from "../src/lib/screen-changes";
import { newsOn, type Changes } from "../src/lib/screen-news";
import {
  always,
  blinking,
  fields,
  looksAt,
  once,
  pointing,
  typing,
} from "./helpers/screens";

/** When there is something, in seconds. */
const timesOf = (looks: readonly ScreenLook[], changes: Changes) =>
  looks.filter((_, look) => changes[look].length).map(({ time }) => time);
const MIDDLE = fields([20, 22], [12, 12]);
const CURSOR = 16 * COLUMNS + 9;

describe("what somebody wants to see on a screen", () => {
  it("is what somebody writes, but not a cursor that blinks", () => {
    const cursor = 12 * COLUMNS + 5;
    const looks = looksAt(
      30,
      blinking(cursor),
      typing(10, 14, { column: 20, row: 12 }),
    );
    const { changes, news } = newsOn(looks);
    const times = timesOf(looks, changes);
    expect(times[0]).toBe(10);
    expect(times.at(-1)).toBe(14);
    expect(times.length).toBeGreaterThan(18);
    expect(changes.flat()).not.toContain(cursor);
    expect(news).toEqual(changes);
  });

  it("is a word as well while somebody thinks about the next one", () => {
    // The cursor waits right behind a short word, for longer than it took.
    const looks = looksAt(
      24,
      typing(6, 8, { column: 20, row: 12 }),
      (time, look) =>
        time > 8 && time < 14 ? blinking(12 * COLUMNS + 24)(time, look) : [],
      typing(14, 16, { column: 24, row: 12 }),
    );
    const times = timesOf(looks, newsOn(looks).news);
    for (const time of [6, 7, 8, 14, 15, 16]) expect(times).toContain(time);
  });

  it("is no clock, wherever it is", () => {
    const top = once(10, fields([45, 47], [0, 0]));
    const bottom = once(10, fields([44, 47], [ROWS - 2, ROWS - 2]));
    for (const clock of [top, bottom]) {
      const looks = looksAt(20, clock);
      expect(newsOn(looks).changes.flat()).toEqual([]);
    }
    // In a page, it could be something else. It is only not worth a closer
    // look.
    const looks = looksAt(20, once(10, MIDDLE));
    const { changes, news } = newsOn(looks);
    expect(timesOf(looks, changes)).toEqual([10]);
    expect(news.flat()).toEqual([]);
  });

  it("is something small that changes right after a click", () => {
    const looks = looksAt(
      20,
      pointing(8, 9.4, [5, 20], [21, 14]),
      once(10, MIDDLE),
    );
    const { news } = newsOn(looks);
    expect(timesOf(looks, news)).toContain(10);
  });

  it("is nothing tiny, unless it goes somewhere", () => {
    // Somebody holds the mouse, and clicks into a line.
    const looks = looksAt(
      20,
      once(5, fields([20, 21], [12, 12])),
      once(10, [CURSOR]),
      once(10.4, [CURSOR]),
    );
    expect(newsOn(looks).changes.flat()).toEqual([]);
  });

  it("is no counter, from its first second to its last", () => {
    const looks = looksAt(30, (time) =>
      time >= 5 && time <= 25 && Number.isInteger(time) ? MIDDLE : [],
    );
    expect(newsOn(looks).changes.flat()).toEqual([]);
  });

  it("is a pointer on its way, however fast it is", () => {
    const cursor = 3 * COLUMNS + 40;
    const looks = looksAt(
      20,
      blinking(cursor),
      pointing(8, 9, [4, 22], [40, 8]),
    );
    const { changes } = newsOn(looks);
    const times = timesOf(looks, changes);
    expect(times[0]).toBe(8);
    expect(times.at(-1)).toBe(9);
    expect(changes.flat()).not.toContain(cursor);
  });

  it("is nothing small that keeps turning", () => {
    const looks = looksAt(20, always(5, 8, fields([20, 21], [12, 13])));
    expect(newsOn(looks).changes.flat()).toEqual([]);
  });

  it("is what happens next to a film that plays on the screen", () => {
    const film = fields([30, 40], [3, 10]);
    const looks = looksAt(
      30,
      always(0, 30, film),
      typing(10, 14, { column: 5, row: 20 }),
    );
    const { changes, news } = newsOn(looks);
    // It should not be missed, but it does not need a closer look.
    expect(timesOf(looks, changes)).toHaveLength(looks.length);
    const times = timesOf(looks, news);
    expect(times[0]).toBe(10);
    expect(times.at(-1)).toBe(14);
  });

  it("is anything big, even for a moment", () => {
    const menu = fields([28, 40], [12, 18]);
    const looks = looksAt(20, once(10, menu), once(13, menu));
    const { news } = newsOn(looks);
    expect(timesOf(looks, news)).toEqual([10, 13]);
    expect(news[50]).toEqual(menu);
  });

  it("does not need any looks", () => {
    expect(newsOn([])).toEqual({ changes: [], news: [] });
  });
});
