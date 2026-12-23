import { describe, expect, it } from "vitest";
import {
  directScreen,
  type Part,
  type ScreenView,
  type Stage,
} from "../src/lib/direct-screen";
import { COLUMNS, ROWS, type ScreenLook } from "../src/lib/screen-changes";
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

const ALL = { x: 0, y: 0, width: 1, height: 1 };
const stage: Stage = { usual: ALL, most: ALL, closest: 2.4 };
/** The camera lies in the lower right corner of the screen. */
const corner: Stage = {
  ...stage,
  covered: { x: 0.75, y: 0.6, width: 0.22, height: 0.36 },
};
/** An upright view of a screen: two fifths of it, unless it moves. */
const cropped: Stage = {
  usual: { x: 0.3, y: 0, width: 0.4, height: 1 },
  most: { width: 0.4, height: 1 },
  closest: 1.6,
};
/** A wide view of an upright screen. */
const flat: Stage = {
  usual: { x: 0, y: 0.3, width: 1, height: 0.4 },
  most: { width: 1, height: 0.4 },
  closest: 1.6,
};

/** Somebody who talks into the camera, except from one second to another. */
const talking = (looks: readonly ScreenLook[], [from, to] = [1e3, 1e3]) =>
  looks.map((look) => ({
    ...look,
    talks: look.time < from || look.time > to,
  }));
const silent = (looks: readonly ScreenLook[]) => talking(looks, [0, 1e3]);
/** "both 0", "closer 8.2", … */
const inShort = (views: readonly ScreenView[]) =>
  views.map(({ show, time }) => `${show} ${time}`);
const shown = (views: readonly ScreenView[]) => views.map(({ show }) => show);
const partOf = (view: ScreenView | undefined) => {
  if (!view || !("part" in view) || !view.part)
    throw new Error("This is no closer look.");
  return view.part;
};
/** Which of these fields are seen in a part of the screen. */
const seenIn = (
  { x, y, width, height }: ReturnType<typeof partOf>,
  changed: readonly number[],
) =>
  changed.filter((field) => {
    const across = ((field % COLUMNS) + 0.5) / COLUMNS;
    const down = (Math.floor(field / COLUMNS) + 0.5) / ROWS;
    return across > x && across < x + width && down > y && down < y + height;
  });
/** Two views that nobody can tell apart. */
const isAlike = (a: object, b: object) => {
  const [first, second] = [a, b].map((view) => ({
    part: ALL,
    show: "",
    ...view,
  }));
  return (
    first.show === second.show &&
    (["x", "y", "width"] as const).every(
      (key) => Math.abs(first.part[key] - second.part[key]) < 0.05,
    )
  );
};
/** Numbers that look random, but are always the same. */
const numbers = (seed: number) => {
  let last = seed;
  return (below: number) => {
    last = (last * 48_271) % 2_147_483_647;
    return last % below;
  };
};
const lastsOf = (views: readonly ScreenView[], end: number) =>
  views.map(({ time }, index) => (views[index + 1]?.time ?? end) - time);

const CURSOR = 14 * COLUMNS + 8;
const MENU = fields([4, 12], [2, 8]);
/** Somebody talks, writes something for six seconds, and talks about it. */
const lesson = looksAt(
  30,
  blinking(CURSOR),
  typing(10, 16, { column: 8, row: 14 }),
);
const LESSON = fields([8, 21], [14, 14]);

describe("what is seen of a screen and a camera", () => {
  it("is both of them when nothing calls for something else", () => {
    expect(directScreen([], stage)).toEqual([]);
    expect(directScreen(silent(looksAt(20)), stage)).toEqual([
      { time: 0, show: "both" },
    ]);
  });

  it("is a face until somebody writes something, and what it is", () => {
    const views = directScreen(talking(lesson), stage);
    expect(shown(views)).toEqual(["camera", "closer", "camera"]);
    const [, closer, after] = views;
    // It is there before the first letter, and stays for a moment after.
    expect(closer.time).toBeGreaterThan(8.5);
    expect(closer.time).toBeLessThan(10);
    expect(after.time).toBeGreaterThan(17);
    expect(after.time).toBeLessThan(20);
    const part = partOf(closer);
    expect(seenIn(part, LESSON)).toEqual(LESSON);
    expect(1 / part.width).toBeGreaterThan(2);
    expect(part.width).toBeCloseTo(part.height, 6);
    // It is in the middle of the picture.
    expect(part.x + part.width / 2).toBeCloseTo(15 / COLUMNS, 1);
    expect(part.y + part.height / 2).toBeCloseTo(14.5 / ROWS, 1);
  });

  it("goes along with a long line", () => {
    const looks = looksAt(28, typing(6, 24, { column: 4, row: 14 }));
    const views = directScreen(silent(looks), stage);
    expect(new Set(shown(views))).toEqual(new Set(["both", "closer"]));
    // Whatever somebody writes right now is always seen.
    for (const { time, changed } of looks) {
      if (!changed.length) continue;
      const part = partOf(views.findLast((view) => view.time <= time));
      expect(seenIn(part, changed)).toEqual(changed);
    }
    const places = views.slice(1).map((view) => partOf(view));
    expect(places.length).toBeGreaterThan(1);
    for (const [index, { x, y }] of places.entries()) {
      expect(y).toBeCloseTo(places[0].y, 1);
      if (index) expect(x).toBeGreaterThan(places[index - 1].x + 0.1);
    }
    // It does not move all the time.
    expect(Math.min(...lastsOf(views, 28))).toBeGreaterThan(3.5);
  });

  it("is never a face that says nothing or is not there", () => {
    const views = directScreen(silent(lesson), stage);
    expect(shown(views)).toEqual(["both", "closer", "both"]);
    const later = directScreen(talking(lesson, [0, 22]), stage);
    expect(shown(later)).toEqual(["both", "closer", "both", "camera"]);
    expect(later[3].time).toBeGreaterThanOrEqual(22);
  });

  it("lets everybody read a slide before somebody talks about it", () => {
    // Another slide every fifteen seconds. The first one is new as well.
    const slide = fields([4, 43], [4, 22]);
    const looks = looksAt(45, once(15, slide), once(30, slide));
    const views = directScreen(talking(looks), stage);
    expect(inShort(views)).toEqual([
      ...["both 0", "camera 4", "both 14.4"],
      ...["camera 19", "both 29.4", "camera 34"],
    ]);
    // It may be faded in.
    const faded = looksAt(30, once(15, MENU), once(15.4, slide));
    const [first] = directScreen(talking(faded), stage);
    expect(first.show).toBe("both");
    // Somebody who opens a menu is about to do more, and the rest stays.
    const opened = looksAt(30, once(15, MENU), once(17, slide));
    const [face, ...others] = directScreen(talking(opened), stage);
    expect(face.show).toBe("camera");
    expect(inShort(others)).toEqual(["both 14.4", "camera 21"]);
  });

  it("needs less time for less", () => {
    const back = (changed: readonly number[]) => {
      const looks = looksAt(26, once(4, MENU), once(15, changed));
      return directScreen(talking(looks), stage).at(-1)!.time - 15;
    };
    const [little, more, most] = [
      fields([10, 17], [8, 9]),
      fields([10, 24], [8, 17]),
      EVERYTHING,
    ].map(back);
    expect(little).toBeGreaterThanOrEqual(1.5);
    expect(little).toBeLessThan(2);
    expect(more).toBeGreaterThan(2.2);
    expect(more).toBeLessThan(3);
    expect(most).toBeCloseTo(4, 6);
  });

  it("is not about a clock and a cursor", () => {
    const looks = looksAt(
      16,
      blinking(CURSOR),
      once(8, fields([44, 47], [0, 0])),
    );
    // What is on the screen all the time only has to be read once.
    expect(inShort(directScreen(talking(looks), stage))).toEqual([
      ...["both 0", "camera 4"],
    ]);
  });

  it("is all of the screen while all of it moves", () => {
    const looks = looksAt(
      30,
      always(10, 18, fields([4, 43], [3, 25])),
      once(20, EVERYTHING),
    );
    const views = directScreen(talking(looks), stage);
    expect(shown(views)).toEqual(["both", "camera", "both", "camera"]);
    expect(views[2].time).toBeLessThanOrEqual(9.4);
    // Whatever is new can be read first.
    expect(views[3].time).toBeGreaterThanOrEqual(24);
  });

  it("goes along when something happens elsewhere", () => {
    const left = typing(6, 12, { column: 4, row: 6 });
    const right = typing(16, 22, { column: 30, row: 22 });
    const looks = looksAt(24, left, right);
    const views = directScreen(silent(looks), stage);
    expect(shown(views)).toEqual(["both", "closer", "closer"]);
    const [first, second] = [partOf(views[1]), partOf(views[2])];
    const written = [fields([4, 17], [6, 6]), fields([30, 43], [22, 22])];
    expect(seenIn(first, written[0])).toEqual(written[0]);
    expect(seenIn(second, written[1])).toEqual(written[1]);
    expect(views[2].time).toBeGreaterThan(12);
    expect(views[2].time).toBeLessThan(16);
  });

  it("does not miss what happens elsewhere in the meantime", () => {
    const menu = fields([36, 45], [18, 23]);
    const page = fields([4, 12], [4, 5]);
    const looks = looksAt(60, always(8, 24, page), always(15, 16.4, menu));
    const views = directScreen(silent(looks), stage);
    expect(shown(views)).toEqual(["both", "closer", "both", "closer", "both"]);
    expect(views[2].time).toBeLessThan(15);
    expect(views[3].time).toBeGreaterThan(16.4);
  });

  it("does not follow a pointer that only passes by", () => {
    const looks = looksAt(
      20,
      pointing(6, 7, [44, 24], [10, 7]),
      typing(7.4, 14, { column: 8, row: 6 }),
    );
    const views = directScreen(silent(looks), stage);
    expect(shown(views)).toEqual(["both", "closer", "both"]);
    const written = fields([8, 22], [6, 6]);
    const part = partOf(views[1]);
    expect(seenIn(part, written)).toEqual(written);
    expect(part.x + part.width).toBeLessThan(0.7);
  });

  it.each([
    ["to the right of it", fields([45, 47], [10, 10])],
    ["below it", fields([12, 14], [24, 24])],
  ])("is not about something small far %s", (_, far) => {
    const written = always(6, 14, fields([8, 15], [10, 10]));
    const looks = looksAt(20, written, once(10, far));
    const views = directScreen(silent(looks), stage);
    expect(shown(views)).toEqual(["both", "closer", "both"]);
    const { x, y, width, height } = partOf(views[1]);
    expect(x + width / 2).toBeCloseTo(12 / COLUMNS, 6);
    expect(y + height / 2).toBeCloseTo(10.5 / ROWS, 6);
  });

  it("is no face for just a moment", () => {
    const moving = fields([4, 43], [3, 25]);
    const pausing = (seconds: number) =>
      looksAt(40, always(0, 14, moving), always(14 + seconds, 40, moving));
    expect(directScreen(talking(pausing(8)), stage)).toEqual([
      { time: 0, show: "both" },
    ]);
    expect(shown(directScreen(talking(pausing(12)), stage))).toEqual([
      ...["both", "camera", "both"],
    ]);
  });

  it("shows both of them again every now and then", () => {
    const views = directScreen(talking(looksAt(64)), stage);
    expect(shown(views)).toEqual([
      ...["both", "camera", "both", "camera"],
      ...["both", "camera", "both", "camera"],
    ]);
    const lasts = lastsOf(views, 64);
    for (const [index, seconds] of lasts.entries()) {
      expect(seconds).toBeGreaterThan(index % 2 ? 10 : 3.7);
      expect(seconds).toBeLessThan(index % 2 ? 14 : 4.5);
    }
  });

  it("begins with a face where a sentence begins", () => {
    const looks = looksAt(30, always(0, 12, fields([4, 43], [3, 25])));
    const usual = directScreen(talking(looks), stage);
    expect(shown(usual)).toEqual(["both", "camera"]);
    const { time } = usual[1];
    const starts = [2, time + 0.7, time + 3];
    expect(inShort(directScreen(talking(looks), stage, starts))).toEqual([
      "both 0",
      `camera ${time + 0.7 - 0.1}`,
    ]);
    // Nobody waits for one that is too far away.
    expect(directScreen(talking(looks), stage, [2, time + 3])).toEqual(usual);
  });

  it("does not change its mind right away", () => {
    // Something happens somewhere else every other second.
    const places = [
      [4, 4],
      [36, 20],
      [6, 20],
      [38, 5],
    ];
    const looks = looksAt(40, (time) => {
      const [column, row] = places[Math.floor(time / 2) % 4];
      return time % 2 < 1 ? fields([column, column + 7], [row, row + 2]) : [];
    });
    const views = directScreen(talking(looks), stage);
    expect(views).toEqual([{ time: 0, show: "both" }]);
  });

  it("is calmer if somebody wants that", () => {
    const looks = looksAt(
      120,
      ...Array.from({ length: 9 }, (_, turn) =>
        typing(turn * 13 + 5, turn * 13 + 10, {
          column: 4 + ((turn * 11) % 30),
          row: 3 + ((turn * 7) % 20),
        }),
      ),
    );
    const counts = [1, 1.6, 4, 100].map(
      (calm) => directScreen(talking(looks), stage, [], calm).length,
    );
    expect(counts[0]).toBeGreaterThan(12);
    expect(counts.toSorted((a, b) => b - a)).toEqual(counts);
    expect(counts.at(-1)).toBe(1);
    // Whoever talks for long is still seen, and only for longer.
    const views = directScreen(talking(looksAt(600)), stage, [], 4);
    expect(shown(views).slice(0, 3)).toEqual(["both", "camera", "both"]);
    expect(views[2].time).toBeGreaterThan(40);
  });

  /** What is behind the camera in the corner of the picture. */
  const hiddenIn = (part: typeof ALL, changed: readonly number[]) => {
    const { x, y, width, height } = corner.covered!;
    return seenIn(
      {
        x: part.x + x * part.width,
        y: part.y + y * part.height,
        width: width * part.width,
        height: height * part.height,
      },
      changed,
    );
  };

  it("puts what happens next to the camera in the corner", () => {
    // It is behind the camera, unless somebody looks closer.
    const written = fields([36, 45], [16, 18]);
    expect(hiddenIn(ALL, written).length).toBeGreaterThan(20);
    const looks = looksAt(24, always(6, 14, written));
    const views = directScreen(silent(looks), corner);
    expect(shown(views)).toEqual(["both", "closer", "both"]);
    const part = partOf(views[1]);
    expect(seenIn(part, written)).toEqual(written);
    expect(hiddenIn(part, written)).toEqual([]);
  });

  it("goes without the camera when that is always in front of it", () => {
    const written = fields([40, 45], [22, 24]);
    const looks = looksAt(24, always(6, 14, written));
    const views = directScreen(talking(looks), corner);
    expect(shown(views)).toEqual(["camera", "screen", "camera"]);
    const part = partOf(views[1]);
    expect(seenIn(part, written)).toEqual(written);
    expect(1 / part.width).toBeCloseTo(2.4, 6);
    // Next to the screen, a camera is not in the way.
    const free = directScreen(talking(looks), stage);
    expect(shown(free)).toEqual(["camera", "closer", "camera"]);
    // Without a closer look, the screen is just as it is.
    const blurred = { ...corner, closest: 1 };
    expect(directScreen(talking(looks), blurred)[1]).toEqual({
      time: views[1].time,
      show: "screen",
    });
  });

  it.each<[string, Partial<Part>, number[]]>([
    ["upper left", {}, fields([1, 6], [1, 4])],
    ["upper right", { x: 0.55 }, fields([41, 46], [1, 4])],
    ["lower left", { y: 0.71 }, fields([1, 6], [22, 25])],
    ["lower right", { x: 0.55, y: 0.71 }, fields([41, 46], [22, 25])],
  ])("shows what is behind a camera in the %s corner", (_, place, written) => {
    const covered = { x: 0.05, y: 0.04, width: 0.4, height: 0.25, ...place };
    const looks = looksAt(24, always(6, 14, written));
    for (const seen of [cropped, flat]) {
      const views = directScreen(silent(looks), { ...seen, covered });
      expect(shown(views)).toEqual(["both", "screen", "both"]);
      expect(seenIn(partOf(views[1]), written)).toEqual(written);
    }
  });

  it("puts it into the middle when there is no camera in front of it", () => {
    // A big camera leaves so little room that a closer look would be small.
    const covered = { x: 0.37, y: 0.37, width: 0.6, height: 0.6 };
    const written = fields([28, 37], [14, 21]);
    const looks = looksAt(24, always(6, 14, written));
    const views = directScreen(silent(looks), { ...stage, covered });
    expect(shown(views)).toEqual(["both", "screen", "both"]);
    const { x, y, width, height } = partOf(views[1]);
    expect(x + width / 2).toBeCloseTo(33 / COLUMNS, 6);
    expect(y + height / 2).toBeCloseTo(18 / ROWS, 6);
  });

  it("looks at the part of a cropped screen where something happens", () => {
    const looks = looksAt(
      26,
      always(6, 12, fields([2, 8], [3, 24])),
      always(16, 24, fields([38, 45], [3, 24])),
    );
    const views = directScreen(silent(looks), cropped);
    expect(shown(views)).toEqual(["both", "closer", "closer"]);
    const [left, right] = [partOf(views[1]), partOf(views[2])];
    for (const { width, height } of [left, right]) {
      expect(width).toBeLessThanOrEqual(0.4 + 1e-9);
      expect(height).toBeLessThanOrEqual(1 + 1e-9);
      expect(width / height).toBeCloseTo(0.4, 6);
    }
    expect(seenIn(left, fields([2, 8], [3, 24]))).toHaveLength(7 * 22);
    expect(seenIn(right, fields([38, 45], [3, 24]))).toHaveLength(8 * 22);
  });

  it("does not look closer than it is sharp", () => {
    const [, closer] = directScreen(silent(lesson), { ...stage, closest: 1.5 });
    expect(partOf(closer).width).toBeCloseTo(1 / 1.5, 6);
    const views = directScreen(silent(lesson), { ...stage, closest: 1.1 });
    expect(views).toEqual([{ time: 0, show: "both" }]);
  });

  it("makes sense, whatever happens", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const random = numbers(seed);
      /** Something of any size, at any place, for any time. */
      const happenings = Array.from({ length: 12 }, () => {
        const [column, row] = [random(COLUMNS), random(ROWS)];
        const [width, height] = [1 + random(12), 1 + random(6)];
        const start = random(560) / 10;
        return always(
          start,
          start + random(50) / 10,
          fields(
            [column, Math.min(COLUMNS - 1, column + width)],
            [row, Math.min(ROWS - 1, row + height)],
          ),
        );
      });
      const looks = looksAt(60, ...happenings);
      const from = random(50);
      const heard = talking(looks, [from, from + random(20)]);
      for (const seen of [stage, corner, cropped]) {
        const views = directScreen(heard, seen);
        expect(views[0].time).toBe(0);
        for (const [index, { time, ...view }] of views.entries()) {
          const before = views[index - 1];
          if (before) {
            expect(time).toBeGreaterThan(before.time);
            expect(isAlike(before, view)).toBe(false);
          }
          if (!("part" in view) || !view.part) continue;
          const { x, y, width, height } = view.part;
          expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
          expect(x + width).toBeLessThanOrEqual(1 + 1e-9);
          expect(y + height).toBeLessThanOrEqual(1 + 1e-9);
          expect(seen.most.width / width).toBeLessThanOrEqual(
            seen.closest + 1e-9,
          );
          expect(width / height).toBeCloseTo(
            seen.most.width / seen.most.height,
            6,
          );
        }
      }
    }
  });

  it("stays inside of the screen", () => {
    for (const [columns, rows] of [
      [
        [0, 3],
        [0, 1],
      ],
      [
        [44, 47],
        [24, 26],
      ],
    ] as const) {
      const looks = looksAt(20, always(5, 12, fields(columns, rows)));
      const { x, y, width, height } = partOf(
        directScreen(silent(looks), stage)[1],
      );
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x + width, y + height)).toBeLessThanOrEqual(1 + 1e-9);
      expect(1 / width).toBeCloseTo(2.4, 6);
    }
  });
});
