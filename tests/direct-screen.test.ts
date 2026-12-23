import { describe, expect, it } from "vitest";
import {
  directScreen,
  zoomOn,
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
/** All of a wide screen in an upright view, with room above and below it. */
const upright: Stage = {
  usual: ALL,
  most: { width: 1, height: 3 },
  closest: 3,
};
/** All of an upright screen in a wide view, with room on both sides. */
const phone: Stage = {
  usual: ALL,
  most: { width: 3, height: 1 },
  closest: 3,
};
/** Captions in front of a view. */
const WORDS = { x: 0, y: 0.68, width: 1, height: 0.1 };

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

  it("stays there afterwards, unless it is seen from too close", () => {
    /** Something happens for four seconds, and nothing else for a minute. */
    const after = (stage: Stage, rows: [number, number]) => {
      const written = fields([40, 45], rows);
      const looks = looksAt(70, always(6, 10, written));
      const views = directScreen(silent(looks), stage);
      return { part: partOf(views[1]), next: shown(views.slice(2)) };
    };
    // The middle of the screen has nothing more to say than its right side.
    const tall = after(cropped, [1, 25]);
    expect(tall.part.width).toBeCloseTo(0.4, 6);
    expect(tall.next).toEqual([]);
    // But nobody looks at one line for a minute.
    const small = after(cropped, [12, 14]);
    expect(small.part.width).toBeLessThan(0.3);
    expect(small.next).toEqual(["both"]);
    // The face that is gone in the meantime comes back in any case.
    const covered = { x: 0.6, y: 0, width: 0.4, height: 1 };
    const views = directScreen(
      silent(looksAt(70, always(6, 10, fields([44, 47], [1, 25])))),
      { ...cropped, covered },
    );
    expect(shown(views)).toEqual(["both", "screen", "both"]);
  });

  it("takes the room around all of a screen first", () => {
    const seen = (written: readonly number[]) => {
      const looks = looksAt(24, always(6, 14, written));
      const views = directScreen(silent(looks), upright);
      expect(shown(views)).toEqual(["both", "closer", "both"]);
      const part = partOf(views[1]);
      expect(seenIn(part, written)).toEqual(written);
      return part;
    };
    // The view is full once a third of the width is seen.
    expect(seen(MENU).width).toBeCloseTo(1 / 3, 6);
    expect(seen(MENU).height).toBe(1);
    // Half of the width is as much closer as there is room for.
    const line = seen(fields([12, 31], [14, 14]));
    expect(line.width).toBeCloseTo(20 / COLUMNS + 0.12, 6);
    expect(line.height).toBe(1);
    // Nothing is closer when something goes from one side to the other.
    const looks = looksAt(24, always(6, 14, fields([2, 45], [14, 14])));
    expect(shown(directScreen(silent(looks), upright))).toEqual(["both"]);
  });

  /** Where a field of the screen is in a view of a part of it. */
  function placeOf(field: number, part: Part, stage: Stage) {
    const zoom = zoomOn(part, stage);
    const [across, down] = [
      ((field % COLUMNS) + 0.5) / COLUMNS,
      (Math.floor(field / COLUMNS) + 0.5) / ROWS,
    ];
    /** Room around a part is the same on both sides. */
    const within = (at: number, from: number, size: number, most: number) => {
      const taken = (size * zoom) / most;
      return (1 - taken) / 2 + ((at - from) / size) * taken;
    };
    return {
      x: within(across, part.x, part.width, stage.most.width),
      y: within(down, part.y, part.height, stage.most.height),
    };
  }
  /** Which share of some fields is behind something in front of the view. */
  const shareBehind = (
    cover: Part,
    written: readonly number[],
    part: Part,
    stage: Stage,
  ) =>
    written.filter((field) => {
      const { x, y } = placeOf(field, part, stage);
      return (
        x > cover.x &&
        x < cover.x + cover.width &&
        y > cover.y &&
        y < cover.y + cover.height
      );
    }).length / written.length;
  /** What is seen while something happens there for eight seconds. */
  function lookAt(written: readonly number[], stage: Stage): Part {
    const looks = looksAt(24, always(6, 14, written));
    const view = directScreen(silent(looks), stage).findLast(
      ({ time }) => time <= 10,
    )!;
    const part = ("part" in view && view.part) || stage.usual;
    expect(seenIn(part, written)).toEqual(written);
    return part;
  }

  it.each<[string, Stage, Partial<Part>]>([
    ["low in a wide view", stage, { y: 0.68 }],
    ["high in a wide view", stage, { y: 0.12 }],
    ["in the middle of a wide view", stage, { y: 0.45 }],
    ["low in an upright view", upright, { y: 0.68 }],
    ["high in an upright view", upright, { y: 0.2 }],
    ["in a flat view of an upright screen", flat, { y: 0.7 }],
    ["on the right of a phone", phone, { y: 0, height: 1, x: 0.68 }],
    ["on the left of a phone", phone, { y: 0, height: 1, x: 0.22 }],
  ])("does not put what happens behind captions %s", (_, seen, place) => {
    const isBeside = place.height === 1;
    const places = Array.from({ length: isBeside ? COLUMNS : ROWS }, (_, at) =>
      isBeside ? fields([at, at], [10, 16]) : fields([10, 16], [at, at]),
    );
    const hidden = places.map((written, index) => {
      const size = 0.08 + (index % 3) * 0.02;
      const words = {
        ...(isBeside ? { ...WORDS, width: size } : { ...WORDS, height: size }),
        ...place,
      };
      const shareIn = (part: Part) => shareBehind(words, written, part, seen);
      const without = lookAt(written, seen);
      const part = lookAt(written, { ...seen, words });
      expect(shareIn(part)).toBe(0);
      // Nothing is different unless it has to be.
      if (!shareIn(without)) expect(part).toEqual(without);
      return shareIn(without);
    });
    // Without knowing about them, it happens now and then.
    expect(hidden).toContain(1);
  });

  it("finds the most room next to captions", () => {
    const written = fields([10, 16], [12, 15]);
    // There is more room below them, or above them.
    for (const [y, least] of [
      [0.42, 1.75],
      [0.48, 1.75],
    ]) {
      const words = { ...WORDS, y };
      const part = lookAt(written, { ...stage, words });
      expect(zoomOn(part, stage)).toBeGreaterThan(least);
      expect(shareBehind(words, written, part, stage)).toBeLessThan(0.2);
    }
  });

  it.each([
    // Above captions that are low, and right of the camera.
    [0.03, WORDS.y, fields([28, 41], [21, 22]), 2.3],
    // Between the camera and the captions.
    [0.03, WORDS.y, fields([0, 13], [12, 13]), 1.75],
    // A little of it is behind captions in the middle.
    [0.03, 0.46, fields([40, 47], [3, 6]), 2.2],
    // And left of the camera.
    [0.75, 0.46, fields([0, 7], [3, 6]), 2.2],
  ])("finds the most room next to a camera, too", (x, y, written, least) => {
    const covered = { x, y: 0.04, width: 0.22, height: 0.36 };
    const words = { ...WORDS, y, height: 0.08 };
    const seen = { ...stage, covered, words };
    const part = lookAt(written, seen);
    expect(zoomOn(part, stage)).toBeGreaterThan(least);
    expect(shareBehind(covered, written, part, stage)).toBe(0);
    expect(shareBehind(words, written, part, stage)).toBeLessThanOrEqual(0.2);
  });

  it("does not get out from behind captions where there is no way", () => {
    const words = { ...WORDS, y: 0.5, height: 0.46 };
    const written = fields([10, 16], [23, 24]);
    const part = lookAt(written, { ...stage, words });
    expect(shareBehind(words, written, ALL, stage)).toBe(1);
    // Then it can just as well be large.
    expect(part).toEqual(lookAt(written, stage));
    expect(zoomOn(part, stage)).toBeCloseTo(2.4, 6);
  });

  it("only takes a step back where captions hide more than a little", () => {
    const zoomsFor = (written: readonly number[]) =>
      [{ ...upright, words: WORDS }, upright].map((stage) =>
        zoomOn(lookAt(written, stage), stage),
      );
    // Rows 18 to 20 of a full view are behind them.
    const [slightly, same] = zoomsFor([
      ...fields([10, 16], [2, 9]),
      ...fields([10, 17], [19, 19]),
    ]);
    expect(slightly).toBe(same);
    const [farther, close] = zoomsFor(fields([10, 16], [17, 20]));
    expect(close).toBe(3);
    expect(farther).toBeLessThan(2.7);
    expect(farther).toBeGreaterThan(2);
  });

  it("does not count what happens elsewhere for a moment", () => {
    // Two of nine lines would be behind captions.
    const lines = always(6, 14, fields([0, 1], [11, 19]));
    const viewsOf = (...others: ReturnType<typeof once>[]) =>
      directScreen(silent(looksAt(24, lines, ...others)), {
        ...upright,
        words: WORDS,
      });
    const views = viewsOf();
    expect(zoomOn(partOf(views[1]), upright)).toBeCloseTo(3 * 0.97, 6);
    expect(viewsOf(once(10, fields([38, 47], [0, 13])))).toEqual(views);
  });

  it("stays away where only a closer look is behind captions", () => {
    const words = WORDS;
    const line = fields([6, 29], [24, 25]);
    expect(lookAt(line, { ...upright, words })).toEqual(ALL);
    const close = lookAt(line, upright);
    expect(zoomOn(close, upright)).toBeGreaterThan(1.5);
    expect(shareBehind(words, line, close, upright)).toBe(1);
    // A few lines of a page are worth it.
    const page = fields([6, 11], [16, 25]);
    const part = lookAt(page, { ...upright, words });
    expect(zoomOn(part, upright)).toBeGreaterThan(2.5);
    expect(shareBehind(words, page, part, upright)).toBeCloseTo(0.2, 6);
  });

  it.each<[string, Partial<Part>]>([
    ["lower right", { x: 0.75, y: 0.6 }],
    ["lower left", { x: 0.03, y: 0.6 }],
    ["upper right", { x: 0.75, y: 0.04 }],
    ["upper left", { x: 0.03, y: 0.04 }],
  ])("hides nothing behind a camera in the %s corner", (_, place) => {
    const covered = { x: 0, y: 0, width: 0.22, height: 0.36, ...place };
    const words = { ...WORDS, y: 0.46, height: 0.08 };
    for (const [width, height] of [
      [4, 3],
      [10, 3],
      [20, 1],
      [28, 3],
    ])
      for (let left = 0; left + width <= COLUMNS; left += 9)
        for (let top = 0; top + height <= ROWS; top += 6) {
          const written = fields(
            [left, left + width - 1],
            [top, top + height - 1],
          );
          for (const seen of [
            { ...stage, covered },
            { ...stage, covered, words },
          ]) {
            const looks = looksAt(24, always(6, 14, written));
            const view = directScreen(silent(looks), seen)[1];
            // Without the camera, there is nothing to be behind of.
            if (view?.show !== "closer") continue;
            const behind = shareBehind(covered, written, view.part, seen);
            expect(behind).toBeLessThan(0.12);
          }
        }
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
      for (const seen of [
        ...[stage, corner, cropped, upright],
        { ...corner, words: WORDS },
        { ...upright, words: WORDS },
      ]) {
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
          const zoom = zoomOn(view.part, seen);
          expect(zoom).toBeLessThanOrEqual(seen.closest + 1e-9);
          // It shows as much as there is room for.
          expect(width).toBeCloseTo(Math.min(1, seen.most.width / zoom), 6);
          expect(height).toBeCloseTo(Math.min(1, seen.most.height / zoom), 6);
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
