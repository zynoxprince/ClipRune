import { describe, expect, it } from "vitest";
import { projectLimitError } from "../src/lib/project-limits";
import { projectSchema } from "../src/lib/project-schema";
import {
  moveScene,
  moveStretch,
  sceneAt,
  showFrom,
  stretchesOf,
  withoutScene,
} from "../src/lib/scenes";
import { MAX_SCENES, splitScenesError } from "../src/lib/split-view";
import { createProject, type SplitScene } from "../src/lib/types";

const clip = { start: 10, end: 30 };
/** The camera at 14, both at 18, and the screen at 22. */
const scenes: SplitScene[] = [
  { time: 14, only: 1 },
  { time: 18 },
  { time: 22, only: 0 },
];

describe("what is seen of a split screen", () => {
  it("is what was chosen last, and both views before that", () => {
    const seen = [10, 13.999, 14, 17, 18, 21, 22, 99].map(
      (time) => sceneAt(scenes, time)?.only,
    );
    expect(seen).toEqual([
      ...[undefined, undefined, 1, 1],
      ...[undefined, undefined, 0, 0],
    ]);
    expect(sceneAt(undefined, 5)).toBeUndefined();
    expect(sceneAt([], 5)).toBeUndefined();
  });

  it("changes from a moment on, until the next change", () => {
    const next = showFrom(scenes, 20, 1, clip);
    expect(next).toEqual([
      { time: 14, only: 1 },
      { time: 18 },
      { time: 20, only: 1 },
      { time: 22, only: 0 },
    ]);
    expect(showFrom(undefined, 12, 0, clip)).toEqual([{ time: 12, only: 0 }]);
    // Everything else is as it was.
    expect(scenes).toHaveLength(3);
  });

  it("has already changed at the very moment that was chosen", () => {
    const time = 12.345_678_9;
    const next = showFrom([], time, 1, clip);
    expect(next[0].time).toBe(12.345);
    expect(sceneAt(next, time)?.only).toBe(1);
  });

  it("replaces what was chosen for about the same moment", () => {
    expect(showFrom(scenes, 14.15, 0, clip)).toEqual([
      { time: 14, only: 0 },
      { time: 18 },
      { time: 22, only: 0 },
    ]);
    // The one that comes right after would only flicker.
    expect(showFrom(scenes, 21.9, 1, clip)).toEqual([
      { time: 14, only: 1 },
      { time: 18 },
      { time: 21.9, only: 1 },
    ]);
  });

  it("begins with a clip if it is chosen at its beginning", () => {
    expect(showFrom([], 10.1, 1, clip)).toEqual([{ time: 10, only: 1 }]);
    expect(showFrom([{ time: 10, only: 1 }], 10.19, 0, clip)).toEqual([
      { time: 10, only: 0 },
    ]);
    // What another part of the video shows says nothing about this one.
    expect(showFrom([{ time: 9.9, only: 0 }], 10.05, 1, clip)).toEqual([
      { time: 9.9, only: 0 },
      { time: 10, only: 1 },
    ]);
  });

  it("does not remember changes after which nothing is different", () => {
    // Both already are there.
    expect(showFrom([], 12, undefined, clip)).toEqual([]);
    expect(showFrom(scenes, 16, 1, clip)).toEqual(scenes);
    // The same again takes the change back.
    expect(showFrom(scenes, 14.1, undefined, clip)).toEqual([
      { time: 22, only: 0 },
    ]);
    // Later changes to the same view are not needed anymore either.
    expect(showFrom(scenes, 18.1, 0, clip)).toEqual([
      { time: 14, only: 1 },
      { time: 18, only: 0 },
    ]);
  });

  it("keeps two looks at the same view apart", () => {
    const close: SplitScene = {
      time: 16,
      only: 1,
      zoom: 200,
      points: [{ time: 16, x: 20, y: 20 }],
    };
    const both = [{ time: 14, only: 1 } as SplitScene, close];
    expect(withoutScene([...both, { time: 20 }], 2)).toEqual(both);
    // One after a close look goes back to the usual one.
    expect(
      withoutScene([close, { time: 18 }, { time: 20, only: 1 }], 1),
    ).toEqual([close, { time: 20, only: 1 }]);
  });
});

describe("changing when views are switched", () => {
  it("goes back to what was seen before when a change is removed", () => {
    expect(withoutScene(scenes, 1)).toEqual([
      { time: 14, only: 1 },
      { time: 22, only: 0 },
    ]);
    expect(withoutScene(scenes, 0)).toEqual([{ time: 22, only: 0 }]);
    // Without the screen there is nothing left but the camera, as before.
    expect(
      withoutScene([scenes[0], { time: 18 }, { time: 22, only: 1 }], 1),
    ).toEqual([scenes[0]]);
  });

  it("stays between the changes next to it, and within the clip", () => {
    const to = (index: number, time: number) =>
      moveScene(scenes, index, time, clip)[index].time;
    expect(to(1, 19.123_4)).toBe(19.123);
    expect(to(1, 3)).toBe(14.2);
    expect(to(1, 29)).toBe(21.8);
    expect(to(0, 2)).toBe(10);
    expect(to(2, 99)).toBe(29.8);
    expect(moveScene(scenes, 1, 19, clip)[0]).toBe(scenes[0]);
  });

  it("begins with a clip that begins between two milliseconds", () => {
    const odd = { start: 10.0337, end: 30 };
    const [first] = showFrom([], 10.1, 1, odd);
    expect(first.time).toBe(10.033);
    expect(stretchesOf([first], odd)).toEqual([{ ...odd, only: 1, index: 0 }]);
    expect(moveScene(scenes, 0, 0, odd)[0].time).toBe(10.033);
    // Numbers that are only almost right mean the ones that they look like.
    expect(moveScene([{ time: 14, only: 1 }], 0, 18.2, clip)[0].time).toBe(
      18.2,
    );
  });

  it("can take the next change along", () => {
    const to = (index: number, time: number) =>
      moveStretch(scenes, index, time, clip).map(({ time }) => time);
    // The camera is seen for four seconds, wherever that is.
    expect(to(0, 15)).toEqual([15, 19, 22]);
    expect(to(0, 5)).toEqual([10, 14, 22]);
    expect(to(0, 28)).toEqual([17.8, 21.8, 22]);
    expect(to(1, 23)).toEqual([14, 23, 27]);
    expect(to(1, 40)).toEqual([14, 25.8, 29.8]);
    expect(to(1, 0)).toEqual([14, 14.2, 18.2]);
    const [first] = moveStretch(scenes, 1, 20, clip);
    expect(first).toBe(scenes[0]);
  });

  it("does not move where there is no room", () => {
    const tight: SplitScene[] = [
      { time: 14, only: 1 },
      { time: 14.1 },
      { time: 14.2, only: 0 },
    ];
    expect(moveScene(tight, 1, 20, clip)).toEqual(tight);
  });
});

describe("what a clip shows, one after the other", () => {
  it("begins with whatever was chosen before it", () => {
    expect(stretchesOf(scenes, clip)).toEqual([
      { start: 10, end: 14 },
      { start: 14, end: 18, only: 1, index: 0 },
      { start: 18, end: 22, index: 1 },
      { start: 22, end: 30, only: 0, index: 2 },
    ]);
    expect(stretchesOf(scenes, { start: 15, end: 20 })).toEqual([
      { start: 15, end: 18, only: 1, index: 0 },
      { start: 18, end: 20, index: 1 },
    ]);
    expect(stretchesOf(scenes, { start: 18, end: 22 })).toEqual([
      { start: 18, end: 22, index: 1 },
    ]);
    expect(stretchesOf(undefined, clip)).toEqual([{ start: 10, end: 30 }]);
  });
});

describe("stored scenes", () => {
  const project = {
    ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
    clips: [{ id: "a", title: "A", start: 10, end: 30 }],
  };
  const withScenes = (splitScenes: unknown) => ({
    ...project,
    clips: [{ ...project.clips[0], appearance: { splitScenes } }],
  });
  const aimed: SplitScene[] = [
    { time: 11, only: 1, zoom: 10 },
    { time: 12, only: 0, zoom: 250, points: [{ time: 12, x: 3, y: 4 }] },
    { time: 13, only: 1, points: [{ time: 13, x: 80, y: 4 }], follows: true },
    { time: 14 },
  ];

  it("come back from a backup as they were", () => {
    const whole = { ...withScenes(aimed), splitChange: "cut" };
    expect(projectSchema.parse(JSON.parse(JSON.stringify(whole)))).toEqual(
      whole,
    );
    // A project that never had any does not get any.
    expect(projectSchema.parse(project)).not.toHaveProperty("splitScenes");
    expect(projectSchema.parse(project)).not.toHaveProperty("splitChange");
  });

  it.each<[string, unknown]>([
    ["a view that does not exist", [{ time: 1, only: 2 }]],
    ["a wrong order", [{ time: 5, only: 1 }, { time: 4 }]],
    ["two at the same time", [{ time: 5, only: 1 }, { time: 5 }]],
    ["a time before the video", [{ time: -1, only: 1 }]],
    ["too much zoom", [{ time: 1, only: 1, zoom: 401 }]],
    [
      "an aim outside of the video",
      [{ time: 1, only: 1, points: [{ time: 1, x: 101, y: 0 }] }],
    ],
    [
      "points in a wrong order",
      [
        {
          time: 1,
          only: 1,
          points: [
            { time: 3, x: 1, y: 0 },
            { time: 2, x: 1, y: 0 },
          ],
        },
      ],
    ],
    [
      "too many",
      Array.from({ length: MAX_SCENES + 1 }, (_, time) => ({ time })),
    ],
  ])("are refused with %s", (_, scenes) => {
    expect(projectSchema.safeParse(withScenes(scenes)).success).toBe(false);
  });

  it("have to be within the video, and not too many", () => {
    const errorWith = (splitScenes: SplitScene[]) =>
      projectLimitError(
        withScenes(splitScenes) as Parameters<typeof projectLimitError>[0],
      );
    expect(errorWith(aimed)).toBeUndefined();
    expect(errorWith([{ time: 61, only: 1 }])).toMatch(/within the source/);
    expect(
      errorWith([{ time: 1, only: 1, points: [{ time: 61, x: 1, y: 1 }] }]),
    ).toBeDefined();
    const many = Array.from({ length: MAX_SCENES + 1 }, (_, index) => ({
      time: index / 10,
    }));
    expect(splitScenesError(many.slice(1), 60)).toBeUndefined();
    expect(errorWith(many)).toMatch(/up to 500 times/);
  });
});
