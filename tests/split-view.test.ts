import { describe, expect, it } from "vitest";
import { MAX_CROP_KEYFRAMES } from "../src/lib/crop-motion";
import { splitPanels } from "../src/lib/split-panels";
import { projectSchema } from "../src/lib/project-schema";
import {
  aimPart,
  isShared,
  movementError,
  splitKeyframesError,
  splitPlaces,
  splitViewAt,
} from "../src/lib/split-view";
import {
  createProject,
  type Project,
  type SplitKeyframe,
} from "../src/lib/types";

const both = (time: number, x: number, x2: number): SplitKeyframe => ({
  time,
  parts: [
    { x, y: 40, zoom: 200 },
    { x: x2, y: 50, zoom: 150 },
  ],
});
const alone = (time: number, x: number): SplitKeyframe => ({
  time,
  parts: [{ x, y: 50 }],
});
/** Two people until the camera shows one of them, and both again. */
const track = [
  both(0, 10, 80),
  both(4, 10, 80),
  both(6, 30, 80),
  alone(8, 60),
  alone(10, 70),
  both(12, 20, 90),
];
const xs = (time: number, of = track) =>
  splitViewAt({ splitKeyframes: of }, time).map(({ x }) => Math.round(x));

describe("what a split screen shows", () => {
  it("aims both halves by hand as long as nobody is followed", () => {
    for (const splitKeyframes of [undefined, []])
      expect(splitViewAt({ splitKeyframes, splitY2: 70 }, 5)).toEqual([
        { x: 20, y: 50, zoom: 100 },
        { x: 80, y: 70, zoom: 100 },
      ]);
    expect(
      splitViewAt({ splitX: 5, splitZoom: 180, splitZoom2: 250 }, 0),
    ).toEqual([
      { x: 5, y: 50, zoom: 180 },
      { x: 80, y: 50, zoom: 250 },
    ]);
  });

  it("moves each half on its own, and starts with the first point", () => {
    expect(xs(0)).toEqual([10, 80]);
    expect(xs(5)).toEqual([20, 80]);
    expect(xs(6)).toEqual([30, 80]);
    expect(xs(2, [both(3, 40, 60)])).toEqual([40, 60]);
    expect(xs(60)).toEqual([20, 90]);
  });

  it("has nothing in between two views and one", () => {
    expect(xs(7.99)).toEqual([30, 80]);
    expect(xs(8)).toEqual([60]);
    expect(xs(9)).toEqual([65]);
    expect(xs(11.9)).toEqual([70]);
    expect(xs(12)).toEqual([20, 90]);
    const settings = { frameMode: "split", splitKeyframes: track } as const;
    expect([2, 9, 13].map((time) => isShared(settings, time))).toEqual([
      true,
      false,
      true,
    ]);
    expect(isShared({ ...settings, frameMode: "fill" }, 2)).toBe(false);
  });

  it("gives somebody who is there alone all of the frame", () => {
    const video = { width: 1920, height: 1080 };
    const settings = { ...video, splitKeyframes: track, cropZoom: 120 };
    const places = (time: number, width = 540) =>
      splitPlaces(settings, time, width, 960);
    expect(places(2).map(({ place }) => place)).toEqual(splitPanels(540, 960));
    const [first, second] = places(2);
    expect(first.zoom).toBeCloseTo(2.4);
    expect(second.zoom).toBeCloseTo(1.8);
    expect(places(9)).toEqual([
      {
        place: { x: 0, y: 0, width: 540, height: 960 },
        focus: expect.objectContaining({ y: 50 }),
        zoom: 1.2,
      },
    ]);
    // Wide frames put both next to each other.
    expect(places(2, 1700)[1].place).toMatchObject({ x: 850, y: 0 });
    // A view never shows less than the video has.
    const far = [{ time: 0, parts: [{ x: 50, y: 50, zoom: 40 }] }] as const;
    const [{ zoom }] = splitPlaces(
      { ...video, splitKeyframes: far as unknown as SplitKeyframe[] },
      0,
      9,
      16,
    );
    expect(zoom).toBe(1);
  });
});

describe("aiming one half of a track", () => {
  it("moves it for as long as it stands still, and leaves the other alone", () => {
    const moved = aimPart(track, 5, 1, { x: 55, y: 60 });
    // The first half is on its way, but the second one is not.
    expect(moved.slice(0, 3).map(({ parts }) => parts[1])).toEqual([
      { x: 55, y: 60, zoom: 150 },
      { x: 55, y: 60, zoom: 150 },
      { x: 55, y: 60, zoom: 150 },
    ]);
    expect(moved.map(({ parts }) => parts[0])).toEqual(
      track.map(({ parts }) => parts[0]),
    );
    expect(moved.slice(3)).toEqual(track.slice(3));
  });

  it("gets there at this moment where it is on its way", () => {
    const moved = aimPart(track, 5, 0, { x: 90, y: 40 });
    expect(moved).toHaveLength(track.length + 1);
    expect(moved.map(({ time }) => time)).toEqual([0, 4, 5, 6, 8, 10, 12]);
    expect(xs(4, moved)).toEqual([10, 80]);
    expect(xs(5, moved)).toEqual([90, 80]);
    expect(xs(6, moved)).toEqual([30, 80]);
    expect(splitKeyframesError(moved, 60)).toBeUndefined();
  });

  it("aims somebody who is there alone, and nobody else", () => {
    const still = [both(0, 10, 80), alone(8, 60), alone(9, 60), both(12, 1, 2)];
    expect(aimPart(still, 11, 0, { x: 5, y: 5 })).toEqual([
      still[0],
      { time: 8, parts: [{ x: 5, y: 5 }] },
      { time: 9, parts: [{ x: 5, y: 5 }] },
      still[3],
    ]);
  });

  it("says so when there is no room for another movement", () => {
    const full = Array.from({ length: MAX_CROP_KEYFRAMES }, (_, index) =>
      both(index, index % 100, 80),
    );
    expect(() => aimPart(full, 5.5, 0, { x: 0, y: 0 })).toThrow(/too often/);
    expect(aimPart(full, 5.5, 1, { x: 0, y: 0 })).toHaveLength(full.length);
  });
});

describe("whether a track can be used", () => {
  it("knows its limits", () => {
    expect(splitKeyframesError(undefined, 60)).toBeUndefined();
    expect(splitKeyframesError(track, 60)).toBeUndefined();
    expect(splitKeyframesError(track, 11)).toMatch(/within the source/);
    expect(splitKeyframesError([track[1], track[0]], 60)).toMatch(/order/);
    expect(splitKeyframesError([both(0, 101, 0)], 60)).toMatch(/can only show/);
    const tiny = [{ time: 0, parts: [{ x: 0, y: 0, zoom: 20 }] }] as const;
    expect(splitKeyframesError(tiny as unknown as SplitKeyframe[], 60)).toMatch(
      /can only show/,
    );
    const many = Array.from({ length: MAX_CROP_KEYFRAMES + 1 }, (_, index) =>
      alone(index, 1),
    );
    expect(splitKeyframesError(many, 1e6)).toMatch(/up to 2,000 times/);
  });

  it("stands for both kinds of movement", () => {
    const late = [{ time: 99, x: 5, y: 5 }];
    expect(movementError({ cropKeyframes: late }, 60)).toBeTruthy();
    expect(movementError({ splitKeyframes: [alone(99, 5)] }, 60)).toBeTruthy();
    expect(movementError({ splitKeyframes: track }, 60)).toBeUndefined();
    expect(movementError(undefined, 60)).toBeUndefined();
  });

  it("survives a backup, for the project and for its clips", () => {
    const project: Project = {
      ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
      frameMode: "split",
      splitZoom: 180,
      splitKeyframes: track,
      clips: [
        {
          id: "one",
          title: "One",
          start: 0,
          end: 20,
          appearance: { splitKeyframes: [], splitZoom2: 220 },
        },
      ],
    };
    const file = JSON.parse(JSON.stringify(project));
    expect(projectSchema.parse(file)).toEqual(file);
    const broken = (splitKeyframes: unknown) =>
      projectSchema.safeParse({ ...file, splitKeyframes }).success;
    expect(broken([{ time: 0, parts: [] }])).toBe(false);
    expect(broken([{ time: 0, parts: Array(3).fill({ x: 1, y: 1 }) }])).toBe(
      false,
    );
    expect(broken([track[2], track[0]])).toBe(false);
    expect(broken([alone(61, 5)])).toBe(false);
  });
});
