import { describe, expect, it } from "vitest";
import { cropRect } from "../src/lib/pictures";
import { frameSize } from "../src/lib/reframe";
import {
  followedAt,
  isShared,
  movingPoints,
  panelsAt,
  splitPlaces,
  videoPanel,
  type LoneScene,
} from "../src/lib/split-view";
import {
  createProject,
  type Aspect,
  type Project,
  type Scene,
} from "../src/lib/types";
import { ownZoom } from "../src/lib/views";
import { recorded, SHAPES } from "./helpers/two-pictures";

const [SCREEN, CAMERA] = [0, 1] as const;
const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two people", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  ...changes,
});
/** Each view with its place and the pixels of the source it shows. */
function views(project: Project, time = 5, scene?: Scene) {
  const { width, height } = frameSize(project);
  return splitPlaces(project, time, width, height, scene).map((view) => {
    const { sx, sy, sw, sh } = cropRect(
      project,
      project,
      view.place,
      view.focus,
      view.zoom,
    );
    return {
      ...view,
      crop: { sx, sy, sw, sh },
      /** Pixels of the frame for one of the video. */
      scale: view.place.width / sw,
      middle: [sx + sw / 2, sy + sh / 2].map(Math.round),
    };
  });
}
const both: Scene = { time: 0 };
const lone = (project: Project, scene: LoneScene, time = 5) =>
  views(project, time, scene)[0];

describe("a recording of which only one picture is seen", () => {
  it("has only one view from a moment on, and both again later", () => {
    const project = recorded({
      splitScenes: [{ time: 10, only: CAMERA }, { time: 20 }],
    });
    expect([5, 10, 15, 20].map((time) => views(project, time).length)).toEqual([
      2, 1, 1, 2,
    ]);
    expect([5, 10, 20].map((time) => isShared(project, time))).toEqual([
      true,
      false,
      true,
    ]);
    expect(views(project, 15)[0].crop.sx).toBeGreaterThan(1600);
  });

  it.each(SHAPES)("shows all of the screen in %s", (aspect) => {
    const project = recorded({ aspect });
    const { place, crop } = lone(project, { time: 0, only: SCREEN });
    const { width, height } = frameSize(project);
    // Not a pixel of the camera, and everything else.
    expect(crop.sx).toBeLessThan(1);
    expect(crop.sw).toBeGreaterThan(1590);
    expect(crop.sw).toBeLessThan(1600);
    expect(crop.sh).toBeGreaterThan(895);
    // As big as the frame lets it be, and in its middle.
    expect(place.width).toBeCloseTo(width, 0);
    const middle = place.y + place.height / 2;
    expect(Math.abs(middle - height / 2)).toBeLessThanOrEqual(0.5);
  });

  it.each(SHAPES)("fills the frame with the camera in %s", (aspect) => {
    const project = recorded({ aspect });
    const { place, crop, middle } = lone(project, { time: 0, only: CAMERA });
    const { width, height } = frameSize(project);
    expect(place).toMatchObject({ x: 0, y: 0, width, height });
    expect(crop.sx).toBeGreaterThan(1600);
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(2500);
    expect(middle).toEqual([2051, expect.any(Number)]);
  });
});

describe("the only view of a split screen", () => {
  const aims = { splitX: 20, splitY: 45, splitX2: 70, splitY2: 55 };

  it.each(SHAPES)("keeps what is in its middle there in %s", (aspect) => {
    const project = talk({ aspect, ...aims, splitZoom: 260, splitZoom2: 300 });
    const usual = views(project, 5, both);
    for (const only of [0, 1] as const) {
      const alone = lone(project, { time: 0, only });
      expect(alone.middle).toEqual(usual[only].middle);
      // Nothing gets bigger or smaller, unless the frame would stay empty.
      expect(alone.scale).toBeGreaterThan(usual[only].scale * 0.99);
      expect(alone.zoom).toBeGreaterThanOrEqual(1);
    }
  });

  it("looks from as near as beside the other one", () => {
    const project = talk({ ...aims, splitZoom: 300 });
    const [first] = views(project, 5, both);
    const alone = lone(project, { time: 0, only: 0 });
    expect(alone.scale).toBeCloseTo(first.scale, 3);
    expect(alone.zoom).toBeCloseTo(1.5, 2);
  });

  it("is seen as a whole if it has a shape of its own", () => {
    const wide = talk({ splitShape: 1.7778, splitShape2: 0 });
    const [first, second] = [0, 1].map((only) =>
      lone(wide, { time: 0, only: only as 0 | 1 }),
    );
    expect(first.crop.sw).toBeGreaterThan(1910);
    expect(first.place.height).toBeCloseTo(316.4, -1);
    expect(second.place.height).toBe(1000);
  });

  it("follows along with what it shows beside the other one", () => {
    const parts = (x: number) =>
      [
        { x: 10, y: 50 },
        { x, y: 50 },
      ] as Project["splitKeyframes"] extends (infer Point)[] | undefined
        ? Point extends { parts: infer Parts }
          ? Parts
          : never
        : never;
    const project = talk({
      splitKeyframes: [
        { time: 0, parts: parts(30) },
        { time: 10, parts: parts(60) },
      ],
    });
    const at = (time: number) =>
      lone(project, { time: 0, only: 1 }, time).middle[0];
    const beside = (time: number) => views(project, time, both)[1].middle[0];
    expect(at(0)).toBeCloseTo(beside(0), -1);
    expect(at(10)).toBeCloseTo(beside(10), -1);
    expect(at(10) - at(0)).toBeGreaterThan(100);
  });

  it("is whoever is there alone if nobody else is", () => {
    const project = talk({
      splitKeyframes: [{ time: 0, parts: [{ x: 80, y: 50 }] }],
    });
    const [usual] = views(project, 5, both);
    for (const only of [0, 1] as const)
      expect(lone(project, { time: 0, only })).toEqual(usual);
  });
});

describe("how close the only view is", () => {
  const zoomed = (project: Project, zoom: number, only: 0 | 1 = 0) =>
    lone(project, { time: 0, only, zoom });

  it.each<[Aspect, number]>([
    ["9:16", 0.3164],
    ["4:5", 0.45],
    ["1:1", 0.5625],
    ["16:9", 1],
  ])(
    "shows all of a picture in %s, whatever else it leaves empty",
    (aspect, least) => {
      const project = talk({ aspect });
      const { place, crop } = zoomed(project, 10);
      const { width } = frameSize(project);
      expect(place.width).toBeCloseTo(width, 0);
      expect(crop.sw).toBeGreaterThan(1915);
      expect(crop.sh).toBeGreaterThan(1075);
      const scene = { time: 0, only: 0, zoom: 10 } as const;
      expect(ownZoom(project, scene, frameSize(project)).zoom).toBeCloseTo(
        least,
        3,
      );
    },
  );

  it("fills the frame at 100 %, and comes closer from there", () => {
    const project = talk();
    expect(zoomed(project, 100)).toMatchObject({
      place: { x: 0, y: 0, width: 562.5, height: 1000 },
      zoom: 1,
    });
    const close = zoomed(project, 200);
    expect(close.zoom).toBeCloseTo(2);
    expect(close.crop.sh).toBeCloseTo(540, 0);
  });

  it("leaves something empty and cuts something off in between", () => {
    const { place, crop, zoom } = zoomed(talk(), 50);
    expect(place).toEqual({ x: 0, y: 250, width: 562.5, height: 500 });
    expect(zoom).toBeCloseTo(1);
    expect(crop.sh).toBeCloseTo(1080, 0);
    expect(crop.sw).toBeCloseTo(1215, 0);
  });

  it("does not depend on anything but itself once somebody chose it", () => {
    const [one, other] = [100, 250].map((splitZoom) =>
      zoomed(talk({ splitZoom }), 150),
    );
    expect(one.scale).toBeCloseTo(other.scale);
  });
});

describe("where the only view is aimed", () => {
  const point = (x: number, y = 50, time = 0) => ({ time, x, y });

  it("is up to whoever chose it, and can move", () => {
    const scene: LoneScene = {
      time: 0,
      only: 0,
      zoom: 200,
      points: [point(0, 0), point(100, 100, 10)],
    };
    expect(lone(talk(), scene, 0).crop).toMatchObject({ sx: 0, sy: 0 });
    const { sx, sw, sy, sh } = lone(talk(), scene, 10).crop;
    expect([sx + sw, sy + sh]).toEqual([1920, 1080]);
    expect(lone(talk(), scene, 5).middle).toEqual([960, 540]);
  });

  it("is never in the other picture", () => {
    const scene = (x: number): LoneScene => ({
      time: 0,
      only: CAMERA,
      zoom: 200,
      points: [point(x)],
    });
    const project = recorded();
    expect(lone(project, scene(95)).middle[0]).toBeGreaterThan(2200);
    // This would be the screen, so the camera is seen as usual.
    expect(lone(project, scene(10)).middle).toEqual(
      lone(project, { time: 0, only: CAMERA, zoom: 200 }).middle,
    );
  });

  it("is what the picture follows as long as it is seen", () => {
    const points = [point(20), point(30, 50, 3)];
    const splitKeyframes: Project["splitKeyframes"] = [
      { time: 0, parts: [point(1), point(2)] },
    ];
    const cropKeyframes = [point(3)];
    const project = talk({
      splitKeyframes,
      cropKeyframes,
      splitScenes: [
        { time: 10, only: 0, points },
        { time: 20, only: 1 },
        { time: 30 },
      ],
    });
    expect(followedAt(project, 5)).toBe(splitKeyframes);
    expect(followedAt(project, 15)).toBe(points);
    expect(followedAt(project, 25)).toBe(splitKeyframes);
    expect(followedAt(project, 35)).toBe(splitKeyframes);
    expect(followedAt({ ...project, frameMode: "fill" }, 15)).toBe(
      cropKeyframes,
    );
  });
});

it("knows the moments at which something moves, as far as it is seen", () => {
  const at = (time: number) => ({ time, x: 50, y: 50 });
  const splitKeyframes: Project["splitKeyframes"] = [2, 12, 22, 32, 42].map(
    (time) => ({ time, parts: [at(time), at(time)] }),
  );
  const cropKeyframes = [at(7)];
  const moments = (splitScenes?: Scene[]) =>
    movingPoints(talk({ splitKeyframes, cropKeyframes, splitScenes })).map(
      ({ time }) => time,
    );
  expect(moments()).toEqual([2, 12, 22, 32, 42]);
  // One view goes its own way for a while, another one stands still.
  expect(
    moments([
      { time: 10, only: 0, points: [at(8), at(11), at(15), at(25)] },
      { time: 20, only: 1, points: [at(20)] },
      { time: 30, only: 1 },
      { time: 40 },
    ]).toSorted((a, b) => a - b),
  ).toEqual([2, 11, 15, 32, 42]);
  expect(
    movingPoints(talk({ frameMode: "fill", splitKeyframes, cropKeyframes })),
  ).toBe(cropKeyframes);
  expect(movingPoints(talk())).toEqual([]);
});

it("gives a picture half of the frame beside the only view", () => {
  const wide = talk({ splitShape: 1.7778, splitShape2: 0 });
  const alone = { ...wide, splitScenes: [{ time: 0, only: 1 as const }] };
  const heights = (project: Project) =>
    panelsAt(project, 5, 1080, 1920).map(({ height }) => height);
  expect(heights(wide)).toEqual([608, 1312]);
  expect(heights(alone)).toEqual([960, 960]);
  const second = talk({ splitShape: 0, splitShape2: 1.7778 });
  expect(videoPanel(second, 5)).toBe(0);
  expect(videoPanel({ ...second, splitScenes: alone.splitScenes }, 5)).toBe(1);
});
