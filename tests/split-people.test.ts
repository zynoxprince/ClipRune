import { describe, expect, it } from "vitest";
import { planSplit, type SplitPlan } from "../src/lib/face-framing";
import { frameRect } from "../src/lib/framing";
import {
  shapedOne,
  splitPanels,
  type SplitRoom,
} from "../src/lib/split-panels";
import type { Sight } from "../src/lib/shots";
import {
  splitKeyframesError,
  splitPlaces,
  splitViewAt,
} from "../src/lib/split-view";
import { ASPECTS, type Aspect } from "../src/lib/types";
import { looksAt, type Seen } from "./helpers/people";

const [WIDTH, HEIGHT] = [1920, 1080];
type Who = (time: number) => readonly Seen[];
const sight = (
  start: number,
  end: number,
  who: Who,
  cuts: number[] = [],
): Sight => ({ start, end, looks: looksAt(start, end, who), cuts });
const planned = (
  sights: Sight[],
  aspect: Aspect = "9:16",
  rest = { x: 50, y: 50 },
  room: SplitRoom = {},
): SplitPlan => {
  const ratio = ASPECTS[aspect];
  const [first, second] = splitPanels(ratio * 1000, 1000, room).map(
    ({ width, height }) => width / height,
  );
  return planSplit(
    sights,
    {
      sourceWidth: WIDTH,
      sourceHeight: HEIGHT,
      ratio,
      panels: [first, second],
      wide: shapedOne(room),
      rest,
    },
    { starts: [] },
  )!;
};
/** What each view shows of the source at some time. */
const seen = (
  plan: SplitPlan,
  time: number,
  aspect: Aspect = "9:16",
  room: SplitRoom = {},
) =>
  splitPlaces(
    { width: WIDTH, height: HEIGHT, splitKeyframes: plan.points, ...room },
    time,
    ASPECTS[aspect] * 1000,
    1000,
  ).map(({ place, focus, zoom }) => {
    const { sx, sy, sw, sh } = frameRect(
      ...([WIDTH, HEIGHT, place.width, place.height] as const),
      ...(["fill", focus.x, focus.y, zoom] as const),
    );
    return { left: sx, right: sx + sw, top: sy, bottom: sy + sh, sw, sh };
  });
const middles = (plan: SplitPlan, time: number) =>
  seen(plan, time).map(({ left, right }) => Math.round((left + right) / 2));
/** How much of a face a view shows. */
function shows(
  view: ReturnType<typeof seen>[number],
  { x, y = 400, size = 120 }: Seen,
): "all" | "none" | "some" {
  const inside = (from: number, to: number, middle: number) => {
    const covered =
      Math.min(to, middle + size / 2) - Math.max(from, middle - size / 2);
    return Math.max(0, covered) / size;
  };
  const share =
    inside(view.left, view.right, x) * inside(view.top, view.bottom, y);
  // Up to an ear or so does not count, which is next to the face itself.
  return share > 0.999 ? "all" : share < 0.16 ? "none" : "some";
}

const left = { x: 480, y: 420, size: 200 };
const right = { x: 1_440, y: 420, size: 200 };

describe("two people who share the frame", () => {
  it("shows one of them in each half, close and without the other", () => {
    for (const aspect of Object.keys(ASPECTS) as Aspect[]) {
      const plan = planned([sight(0, 20, () => [right, left])], aspect);
      expect(plan).toMatchObject({ people: 2, switches: 0, empty: 0 });
      expect(plan.shared).toBeCloseTo(20);
      const [first, second] = seen(plan, 5, aspect);
      // Whoever sits on the left comes first.
      expect([left, right].map((who) => shows(first, who))).toEqual([
        "all",
        "none",
      ]);
      expect([left, right].map((who) => shows(second, who))).toEqual([
        "none",
        "all",
      ]);
      for (const { sh } of [first, second]) {
        expect(200 / sh).toBeGreaterThan(0.25);
        expect(200 / sh).toBeLessThan(0.5);
      }
      // They sit still, and so does the picture.
      expect(plan.points).toHaveLength(2);
    }
  });

  it("stays with each of them", () => {
    const walks = (time: number) => ({ ...right, x: 1_200 + time * 20 });
    const plan = planned([sight(0, 20, (time) => [left, walks(time)])]);
    expect(plan.points.length).toBeGreaterThan(2);
    for (let time = 0; time < 20; time += 0.5) {
      const [first, second] = seen(plan, time);
      expect(shows(first, left)).toBe("all");
      expect(shows(second, walks(time))).toBe("all");
    }
    const still = plan.points.map(({ parts }) => parts[0]);
    expect(new Set(still.map(({ x }) => x)).size).toBe(1);
  });

  it("gives all of the frame to whoever is left", () => {
    const plan = planned([
      sight(0, 30, (time) => (time < 12 ? [left, right] : [left])),
    ]);
    expect(seen(plan, 5)).toHaveLength(2);
    const [whole, ...others] = seen(plan, 25);
    expect(others).toEqual([]);
    expect((whole.left + whole.right) / 2).toBeCloseTo(480, -1);
    expect(plan.switches).toBe(1);
    expect(plan.shared).toBeGreaterThan(11);
    expect(plan.shared).toBeLessThan(13);
  });

  it("does not mind if somebody turns away for a moment", () => {
    const away = (from: number, to: number) =>
      planned([
        sight(0, 30, (time) =>
          time > from && time < to ? [left] : [left, right],
        ),
      ]);
    expect(away(10, 16).points).toHaveLength(2);
    // Somebody may also look away right at the beginning or the end.
    expect(away(-1, 1.5).points).toHaveLength(2);
    expect(away(28.5, 31).points).toHaveLength(2);
    expect(away(8, 22).switches).toBe(2);
  });

  it("changes with the camera, at exactly that picture", () => {
    const close = { x: 1_100, y: 460, size: 420 };
    const plan = planned([
      sight(
        10,
        40,
        (time) => (time >= 20 && time < 30 ? [close] : [left, right]),
        [20, 30],
      ),
    ]);
    const views = (time: number) =>
      splitViewAt({ splitKeyframes: plan.points }, time).length;
    expect([10, 19.999, 20, 29.999, 30, 40].map(views)).toEqual([
      2, 2, 1, 1, 2, 2,
    ]);
    expect(middles(plan, 20)[0]).toBeCloseTo(1_100, -1);
    expect(middles(plan, 30)).toEqual(middles(plan, 15));
    expect(plan).toMatchObject({ cuts: 2, switches: 0 });
    expect(plan.shared).toBeCloseTo(20);
    expect(splitKeyframesError(plan.points, 40)).toBeUndefined();
  });

  it("has the frame together if they are too close to tell apart", () => {
    const near = [
      { x: 900, size: 260, talks: true },
      { x: 1_130, size: 260 },
    ];
    const plan = planned([sight(0, 20, () => near)]);
    expect(plan.shared).toBe(0);
    const [whole, ...others] = seen(plan, 10);
    expect(others).toEqual([]);
    expect(whole.left).toBeLessThan(900);
    expect(whole.right).toBeGreaterThan(900);
  });

  it("goes back to where somebody aimed while nobody is there", () => {
    const plan = planned(
      [
        sight(0, 10, () => [left, right]),
        sight(50, 60, () => []),
        sight(90, 99, () => [right]),
      ],
      "9:16",
      { x: 12, y: 50 },
    );
    expect(splitViewAt({ splitKeyframes: plan.points }, 55)).toEqual([
      { x: 12, y: 50 },
    ]);
    expect(plan).toMatchObject({ empty: 10, seconds: 29 });
    expect(planned([sight(0, 10, () => [])]).points).toEqual([]);
  });
});

describe("more than two people", () => {
  const seats = [320, 960, 1_600];
  /** Everybody says something for five seconds, one after another. */
  const round = (order: readonly number[]) => (time: number) =>
    seats.map((x, who) => ({
      x,
      size: 170,
      talks: order[Math.floor(time / 5)] === who,
    }));

  it("shows whoever talks, next to whoever did before", () => {
    const order = [0, 1, 2, 1, 0, 2];
    const plan = planned([sight(0, 30, round(order))]);
    const who = (time: number) =>
      middles(plan, time).map((x) =>
        seats.findIndex((seat) => Math.abs(seat - x) < 60),
      );
    order.forEach((talker, turn) =>
      expect(who(turn * 5 + 2.5)).toContain(talker),
    );
    expect(who(2.5)).toEqual([0, 1]);
    expect(who(12.5)).toEqual([2, 1]);
    expect(plan.people).toBe(3);
    expect(plan.shared).toBeCloseTo(30);
  });

  it("never lets anybody change sides while they are there", () => {
    const plan = planned([sight(0, 40, round([2, 0, 1, 0, 2, 1, 0, 2]))]);
    let before: number[] = [];
    for (let time = 0; time < 40; time += 0.2) {
      const now = middles(plan, time);
      const stays = (side: 0 | 1) => Math.abs(now[side] - before[side]) < 60;
      if (before.length) expect(stays(0) || stays(1)).toBe(true);
      before = now;
    }
  });
});

describe("a camera picture next to a screen", () => {
  const face = (x: number, y = 860): Seen => ({ x, y, size: 130 });

  it("gets one half, and the screen the other", () => {
    for (const x of [250, 1_670]) {
      const plan = planned([sight(0, 20, () => [face(x)])]);
      expect(plan).toMatchObject({ people: 1, switches: 0 });
      expect(plan.shared).toBeCloseTo(20);
      const [camera, screen] = seen(plan, 10);
      expect(shows(camera, face(x))).toBe("all");
      expect(130 / camera.sh).toBeGreaterThan(0.3);
      // All of the height, and nothing of the face.
      expect(screen.sh).toBeCloseTo(HEIGHT);
      expect(shows(screen, face(x))).toBe("none");
      expect(screen.left).toBeLessThan(WIDTH / 2);
      expect(screen.right).toBeGreaterThan(WIDTH / 2);
    }
  });

  it("leaves the wide view to the screen, wherever that is", () => {
    const show = (room: SplitRoom, aspect: Aspect = "9:16") => {
      const rest = { x: 50, y: 50 };
      const plan = planned(
        [sight(0, 20, () => [face(250)])],
        aspect,
        rest,
        room,
      );
      return seen(plan, 10, aspect, room);
    };
    const [screen, camera] = show({ splitShape: 1.7778 });
    // All of the screen, but for a last line of pixels.
    expect(screen.sw).toBeGreaterThan(WIDTH - 10);
    expect(shows(camera, face(250))).toBe("all");
    expect(camera.sh).toBeLessThan(HEIGHT / 2);
    const [above, below] = show({ splitShape2: 1.7778 });
    expect(below.sw).toBeCloseTo(screen.sw);
    expect(shows(above, face(250))).toBe("all");
    const [behind, corner] = show({ splitShape: "frame" }, "16:9");
    expect(behind.sw).toBeCloseTo(WIDTH);
    expect(shows(corner, face(250))).toBe("all");
    expect(corner.sw).toBeCloseTo(corner.sh);
  });

  it("is a person like any other if it is big, in the middle or moves", () => {
    const whole = (who: Who) =>
      expect(planned([sight(0, 20, who)]).shared).toBe(0);
    whole(() => [{ x: 250, y: 500, size: 300 }]);
    whole(() => [face(960)]);
    whole((time) => [face(100 + time * 40)]);
  });
});
