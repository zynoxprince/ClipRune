import { describe, expect, it } from "vitest";
import { COLUMNS, ROWS, type ScreenLook } from "../src/lib/screen-changes";
import { neverRests, newsOn, type Changes } from "../src/lib/screen-news";
import {
  always,
  blinking,
  EVERYTHING,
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
/** Somebody who talks: at each look, another part of them moves. */
const somebody =
  ([left, right]: [number, number], [top, bottom]: [number, number]) =>
  (_: number, look: number) =>
    fields([left, right], [top, bottom]).filter(
      (field) => ((field % COLUMNS) * 5 + look * 3 + (field >> 5)) % 7 < 2,
    );
const inTheCorner = somebody([38, 46], [18, 26]);
const MENU = fields([4, 12], [2, 8]);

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

  it.each([
    ["left", 0],
    ["right", COLUMNS - 1],
  ] as const)("is no bar to scroll with at the %s", (_, column) => {
    const bar = fields([column, column], [4, 19]);
    const looks = looksAt(30, once(10, bar), once(12, bar), once(13, bar));
    expect(newsOn(looks).changes.flat()).toEqual([]);
    // But it is part of a page that goes on.
    const page = fields([column ? 30 : 0, column || 17], [4, 19]);
    const { news } = newsOn(looksAt(30, once(10, page)));
    expect(news[50]).toEqual(page);
  });

  it.each([20, 60, 600])(
    "is what happens next to somebody who talks, for %i seconds",
    (seconds) => {
      const looks = looksAt(
        seconds,
        inTheCorner,
        typing(10, 14, { column: 5, row: 12 }),
        once(16, MENU),
      );
      const { changes, news } = newsOn(looks);
      const times = timesOf(looks, news);
      expect(times[0]).toBe(10);
      expect(times.at(-1)).toBe(16);
      expect(news[16 * 5]).toEqual(MENU);
      expect(Math.max(...news.flat().map((field) => field % COLUMNS))).toBe(14);
      // They should still be seen, if there is a choice.
      expect(changes[25].length).toBeGreaterThan(5);
    },
  );

  it("is what happens next to somebody who hardly moves", () => {
    // Each part of them moves once in two and a half seconds.
    const calm = (_: number, look: number) =>
      fields([38, 46], [18, 26]).filter(
        (field) => (field * 5 + look) % 13 === 0,
      );
    const looks = looksAt(60, calm, once(16, MENU));
    expect(timesOf(looks, newsOn(looks).news)).toEqual([16]);
  });

  it("is what happens next to somebody in a short clip, too", () => {
    const looks = looksAt(11, inTheCorner, once(6, MENU));
    expect(timesOf(looks, newsOn(looks).news)).toEqual([6]);
  });

  it("is something that goes on for a while", () => {
    const looks = looksAt(30, always(10, 20, MENU));
    const times = timesOf(looks, newsOn(looks).news);
    expect([times.length, times[0], times.at(-1)]).toEqual([51, 10, 20]);
  });

  it("is what happens next to a film in a short clip, too", () => {
    const looks = looksAt(
      8,
      always(0, 8, fields([30, 40], [3, 10])),
      typing(3, 6, { column: 5, row: 20 }),
    );
    const times = timesOf(looks, newsOn(looks).news);
    expect([times[0], times.at(-1)]).toEqual([3, 6]);
    // Nothing is a habit that has only been there a few times.
    const menus = looksAt(7, once(1, MENU), once(3, MENU), once(5, MENU));
    expect(timesOf(menus, newsOn(menus).news)).toEqual([1, 3, 5]);
  });

  it("is what is new around something that goes on by itself", () => {
    const counter = fields([20, 21], [12, 12]);
    const page = fields([2, 45], [3, 24]);
    const looks = looksAt(30, always(0, 30, counter), once(15, page));
    const { news } = newsOn(looks);
    expect(timesOf(looks, news)).toEqual([15]);
    expect(news[75]).toEqual(page.filter((field) => !counter.includes(field)));
  });

  it("is no wave of a hand either", () => {
    const waving = fields([34, 37], [16, 19]);
    const looks = looksAt(
      40,
      inTheCorner,
      always(12, 13, waving),
      always(25, 26, waving),
    );
    expect(newsOn(looks).news.flat()).toEqual([]);
  });

  it("is still a page after many others", () => {
    // Each of them takes the place of everything, every two seconds.
    const looks = looksAt(20, (time) =>
      time && time % 2 === 0 ? EVERYTHING : [],
    );
    const { news } = newsOn(looks);
    expect(timesOf(looks, news)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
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

describe("a picture that never stands still", () => {
  /** A bit of everything moves. */
  const film = somebody([0, COLUMNS - 1], [0, ROWS - 1]);

  it("is what a camera sees", () => {
    for (const seconds of [5, 20, 600]) {
      expect(neverRests(looksAt(seconds, film))).toBe(true);
      expect(neverRests(looksAt(seconds, somebody([14, 34], [4, 26])))).toBe(
        true,
      );
    }
  });

  it("is no screen, whatever happens on it", () => {
    for (const looks of [
      [],
      looksAt(0),
      looksAt(60),
      looksAt(60, typing(5, 25, { column: 3, row: 9 })),
      looksAt(60, blinking(CURSOR), pointing(10, 50, [2, 2], [40, 20])),
      looksAt(60, once(20, EVERYTHING), always(30, 45, EVERYTHING)),
    ])
      expect(neverRests(looks)).toBe(false);
  });

  it("is no screen on which somebody talks in a corner", () => {
    for (const seconds of [15, 60, 600]) {
      const looks = looksAt(
        seconds,
        inTheCorner,
        typing(3, 9, { column: 3, row: 9 }),
        once(12, MENU),
      );
      expect(neverRests(looks)).toBe(false);
      // Even if they are all there is to see.
      expect(neverRests(looksAt(seconds, inTheCorner))).toBe(false);
    }
  });

  it("can have something else in its corner that never rests", () => {
    // What is left out is one of them, and never both.
    const looks = looksAt(60, somebody([12, 35], [6, 26]), inTheCorner);
    expect(neverRests(looks)).toBe(true);
    const two = looksAt(60, inTheCorner, somebody([1, 9], [18, 26]));
    expect(neverRests(two)).toBe(true);
  });
});
