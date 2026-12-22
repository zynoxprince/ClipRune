import { describe, expect, it } from "vitest";
import {
  cropFocusAtTime,
  cropKeyframesError,
  focusTime,
  MAX_CROP_KEYFRAMES,
} from "../src/lib/crop-motion";
import {
  planFraming,
  type Crop,
  type FramingPlan,
  type Sight,
} from "../src/lib/face-framing";
import { frameRect } from "../src/lib/framing";
import { ASPECTS } from "../src/lib/types";
import { looksAt, type Seen } from "./helpers/people";

const crop: Crop = {
  sourceWidth: 1920,
  sourceHeight: 1080,
  ratio: ASPECTS["9:16"],
  rest: { x: 50, y: 50 },
};
const silent = { starts: [] };
/** Everything here can be planned, unless a test says otherwise. */
const planned = (...what: Parameters<typeof planFraming>) =>
  planFraming(...what)!;
const sight = (
  start: number,
  end: number,
  who: (time: number) => readonly Seen[],
  cuts: number[] = [],
): Sight => ({ start, end, looks: looksAt(start, end, who), cuts });

/** The part of the source that is shown at some time, by its edges. */
function shown(plan: FramingPlan, at: number, view = crop) {
  const { x, y } = cropFocusAtTime(
    { cropX: view.rest.x, cropY: view.rest.y, cropKeyframes: plan.points },
    at,
  );
  const { sx, sy, sw, sh } = frameRect(
    view.sourceWidth,
    view.sourceHeight,
    view.ratio * 1000,
    1000,
    "fill",
    x,
    y,
    view.zoom,
  );
  return { left: sx, right: sx + sw, top: sy, bottom: sy + sh, sw, sh };
}
const middle = (plan: FramingPlan, at: number) => {
  const { left, right } = shown(plan, at);
  return (left + right) / 2;
};

describe("keeping people in the picture", () => {
  it("puts somebody who sits still into the middle, once and for all", () => {
    const plan = planned([sight(10, 20, () => [{ x: 700 }])], crop, silent);
    expect(plan).toMatchObject({ people: 1, switches: 0, cuts: 0, empty: 0 });
    expect(plan.seconds).toBe(10);
    expect(plan.points).toHaveLength(2);
    expect(plan.points[0].x).toBe(plan.points[1].x);
    expect(middle(plan, 15)).toBeCloseTo(700, 0);
    // The other direction has no room to move, and stays as it was aimed.
    expect(plan.points[0].y).toBe(50);
  });

  it.each([
    ["1:1", 1],
    ["4:5", 1.5],
    ["9:16", 2],
    ["16:9", 1.4],
  ] as const)("works in %s at zoom %s, up to the edges", (aspect, zoom) => {
    const view: Crop = { ...crop, ratio: ASPECTS[aspect], zoom };
    for (const [x, y] of [
      [70, 100],
      [960, 500],
      [1_850, 1_000],
    ]) {
      const plan = planned([sight(0, 5, () => [{ x, y }])], view, silent);
      const { left, right, top, bottom } = shown(plan, 2, view);
      expect(left).toBeLessThanOrEqual(Math.max(0, x - 60) + 0.5);
      expect(right).toBeGreaterThanOrEqual(Math.min(1_920, x + 60) - 0.5);
      expect(top).toBeLessThanOrEqual(Math.max(0, y - 60) + 0.5);
      expect(bottom).toBeGreaterThanOrEqual(Math.min(1_080, y + 60) - 0.5);
    }
  });

  it("jumps to whoever begins to talk, just before the first word", () => {
    const plan = planned(
      [
        sight(0, 12, (time) => [
          { x: 400, talks: time < 6.2 },
          { x: 1_500, talks: time >= 6.2 },
        ]),
      ],
      crop,
      { starts: [0, 3, 6.2, 9] },
    );
    expect(plan).toMatchObject({ people: 2, switches: 1 });
    expect(middle(plan, 3)).toBeCloseTo(400, 0);
    expect(middle(plan, 6.099)).toBeCloseTo(400, 0);
    expect(middle(plan, 6.1)).toBeCloseTo(1_500, 0);
    expect(middle(plan, 10)).toBeCloseTo(1_500, 0);
  });

  it("shows everybody where there is room, and nobody in between", () => {
    const pair = [{ x: 850, talks: true }, { x: 1_050 }];
    const together = planned([sight(0, 10, () => pair)], crop, silent);
    expect(together).toMatchObject({ people: 2, switches: 0 });
    expect(middle(together, 5)).toBeCloseTo(950, 0);
    const wide = { ...crop, zoom: 2 };
    const one = planned([sight(0, 10, () => pair)], wide, silent);
    const { left, right } = shown(one, 5, wide);
    expect((left + right) / 2).toBeCloseTo(850, 0);
  });

  it("leaves out people in the background", () => {
    const plan = planned(
      [
        sight(0, 10, () => [
          { x: 400, size: 200 },
          { x: 1_500, size: 60, talks: true },
        ]),
      ],
      crop,
      silent,
    );
    expect(plan.people).toBe(1);
    expect(middle(plan, 5)).toBeCloseTo(400, 0);
  });

  it("changes with the camera, at exactly that picture", () => {
    const cut = 5 + 11 / 30;
    const plan = planned(
      [
        sight(0, 10, (time) => (time < cut ? [{ x: 400 }] : [{ x: 1_400 }]), [
          cut,
        ]),
      ],
      crop,
      silent,
    );
    expect(plan).toMatchObject({ people: 1, cuts: 1, switches: 0 });
    const track = { cropX: 50, cropKeyframes: plan.points };
    const at = (time: number, picture: number) =>
      middle(plan, focusTime(track, time, picture));
    const before = cut - 1 / 30;
    expect(at(before, before)).toBeCloseTo(400, 0);
    expect(at(cut, cut)).toBeCloseTo(1_400, 0);
    // Whatever a clock says, the crop goes with the picture that is there.
    expect(at(cut + 0.02, before)).toBeCloseTo(400, 0);
    expect(at(cut - 0.02, cut)).toBeCloseTo(1_400, 0);
  });

  it("does not move for a flash that is no camera cut", () => {
    const plan = planned(
      [sight(0, 10, () => [{ x: 700 }], [3, 6.5])],
      crop,
      silent,
    );
    expect(new Set(plan.points.map(({ x }) => x)).size).toBe(1);
  });

  it("aims at the next moment of a reel before it is shown", () => {
    const plan = planned(
      [sight(10, 15, () => [{ x: 400 }]), sight(60, 66, () => [{ x: 1_400 }])],
      crop,
      silent,
    );
    expect(plan.seconds).toBe(11);
    expect(middle(plan, 15)).toBeCloseTo(400, 0);
    expect(middle(plan, 59.6)).toBeCloseTo(1_400, 0);
    expect(middle(plan, 60)).toBeCloseTo(1_400, 0);
  });

  it("goes back to where somebody aimed while nobody is there", () => {
    const rest = { x: 20, y: 50 };
    const plan = planned(
      [
        sight(
          0,
          15,
          (time) => (time >= 5 && time < 10 ? [] : [{ x: 1_400 }]),
          [5, 10],
        ),
      ],
      { ...crop, rest },
      silent,
    );
    expect(plan.empty).toBeCloseTo(5, 5);
    expect(middle(plan, 2)).toBeCloseTo(1_400, 0);
    expect(cropFocusAtTime({ cropX: 0, cropKeyframes: plan.points }, 7).x).toBe(
      20,
    );
    expect(middle(plan, 12)).toBeCloseTo(1_400, 0);
  });

  it("has nothing to say about a video without people", () => {
    const plan = planned([sight(0, 10, () => [])], crop, silent);
    expect(plan).toMatchObject({ points: [], people: 0, empty: 10 });
    expect(planned([], crop, silent).points).toEqual([]);
  });

  it("tells how many people are there at the same time", () => {
    // One leaves on the left before another one comes in on the right.
    const plan = planned(
      [
        sight(0, 12, (time) =>
          time < 5 ? [{ x: 400 }] : time < 7 ? [] : [{ x: 1_600 }],
        ),
      ],
      crop,
      silent,
    );
    expect(plan.people).toBe(1);
    expect(middle(plan, 4)).toBeCloseTo(400, 0);
    expect(middle(plan, 11)).toBeCloseTo(1_600, 0);
  });

  it("fits a hectic half hour into what a project can store", () => {
    // Three people who take turns every second, with a cut every four.
    const cuts = Array.from({ length: 449 }, (_, index) => (index + 1) * 4);
    const plan = planned(
      [
        sight(
          0,
          1_800,
          (time) =>
            [300, 900, 1_500].map((x, who) => ({
              x: x + (Math.floor(time / 4) % 7) * 30 + 200 * Math.sin(time),
              talks: Math.floor(time) % 3 === who,
            })),
          cuts,
        ),
      ],
      crop,
      { starts: Array.from({ length: 1_800 }, (_, index) => index) },
    );
    expect(plan.cuts).toBe(449);
    expect(plan.points.length).toBeLessThanOrEqual(MAX_CROP_KEYFRAMES);
    expect(cropKeyframesError(plan.points, 1_800)).toBeUndefined();
  });

  it("gives up when there are more camera cuts than that", () => {
    const cuts = Array.from({ length: 1_500 }, (_, index) => index + 1);
    const place = (time: number) => (Math.floor(time) % 2 ? 400 : 1_500);
    const hectic = sight(0, 1_501, (time) => [{ x: place(time) }], cuts);
    expect(planFraming([hectic], crop, silent)).toBeUndefined();
  });

  it("copes with hours of people who talk to each other", () => {
    const turn = (time: number) => Math.floor(time / 9) % 2;
    const plan = planned(
      [
        sight(0, 4 * 3_600, (time) => [
          { x: 400 + 20 * Math.sin(time / 50), talks: turn(time) === 0 },
          { x: 1_500, talks: turn(time) === 1 },
        ]),
      ],
      crop,
      { starts: Array.from({ length: 1_600 }, (_, index) => index * 9) },
    );
    expect(plan.people).toBe(2);
    expect(plan.points.length).toBeLessThanOrEqual(MAX_CROP_KEYFRAMES);
  });
});
