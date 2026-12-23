import { describe, expect, it } from "vitest";
import { cropRect } from "../src/lib/pictures";
import { projectSchema } from "../src/lib/project-schema";
import {
  frameSize,
  isAim,
  comparedWithUsual,
  keepAims,
  lookCloserAt,
  movePicture,
  ownSceneAt,
  resetScene,
  sceneZoom,
  swapViews,
  waysToMove,
  zoomFrom,
  zoomPicture,
  zoomScene,
} from "../src/lib/reframe";
import { showFrom, tidyScenes } from "../src/lib/scenes";
import { drawingAt } from "../src/lib/scene-motion";
import { mainView, splitPlaces } from "../src/lib/split-view";
import {
  createProject,
  type Project,
  type SplitKeyframe,
  type Scene,
} from "../src/lib/types";
import { recorded, SHAPES } from "./helpers/two-pictures";

const [SCREEN, CAMERA] = [0, 1] as const;
const range = { start: 0, end: 60 };
const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two people", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  ...{ splitX: 15, splitX2: 85, splitZoom: 130, splitZoom2: 130 },
  ...changes,
});
/** Each view with the pixels of the source that it shows. */
function views(project: Project, time: number) {
  const { width, height } = frameSize(project);
  return splitPlaces(project, time, width, height).map(
    ({ place, focus, zoom }) => {
      const crop = cropRect(project, project, place, focus, zoom);
      const { sx, sy, sw, sh } = crop;
      return { place, crop, x: sx + sw / 2, y: sy + sh / 2 };
    },
  );
}
const after = (project: Project, changes: Partial<Project>): Project => ({
  ...project,
  ...changes,
});
const own = (project: Project, time: number, panel: 0 | 1 = 0) =>
  ownSceneAt(project, { time, panel })!;

describe("a closer look at one of both views", () => {
  it.each(SHAPES)("leaves the other one alone in %s", (aspect) => {
    const project = recorded({ aspect });
    const next = after(project, zoomFrom(project, 20, range));
    expect(next.splitScenes).toEqual([{ time: 20, closer: SCREEN, zoom: 200 }]);
    expect(views(next, 19)).toEqual(views(project, 19));
    const [screen, camera] = views(project, 20);
    const [closer, same] = views(next, 20);
    expect(same).toEqual(camera);
    // It has the same place, and shows half as much around the same middle.
    expect(closer.place).toEqual(screen.place);
    expect(closer.crop.sw).toBeCloseTo(screen.crop.sw / 2, 0);
    expect(closer.x).toBeCloseTo(screen.x, 0);
    expect(closer.y).toBeCloseTo(screen.y, 0);
    expect(comparedWithUsual(next, own(next, 20))).toBe("closer");
  });

  it("is for the screen, wherever that is, or for the first view", () => {
    expect(mainView(recorded())).toBe(0);
    expect(mainView(recorded({ splitX: 75, splitX2: 25 }))).toBe(1);
    expect(mainView(talk({ splitShape: "frame" }))).toBe(0);
    expect(mainView(talk({ splitShape2: 1.7778 }))).toBe(1);
    expect(mainView(talk())).toBe(0);
    const swapped = recorded({ splitX: 75, splitX2: 25 });
    expect(zoomFrom(swapped, 20, range).splitScenes).toEqual([
      { time: 20, closer: 1, zoom: expect.any(Number) },
    ]);
    // People get less of it than screens do.
    const { splitScenes } = zoomFrom(talk(), 20, range);
    expect(splitScenes).toEqual([{ time: 20, closer: 0, zoom: 175.5 }]);
  });

  it("can go on getting closer, and ends as usual", () => {
    let project = recorded();
    for (const time of [10, 20, 30])
      project = after(project, zoomFrom(project, time, range));
    expect(project.splitScenes!.map(({ zoom }) => zoom)).toEqual([
      200, 400, 400,
    ]);
    const usual = showFrom(project.splitScenes, 40, undefined, range);
    expect(usual.at(-1)).toEqual({ time: 40 });
    expect(usual).toHaveLength(4);
    // What is as usual already does not have to become it again.
    expect(showFrom(usual, 50, undefined, range)).toEqual(usual);
    expect(tidyScenes([{ time: 5, closer: 0 }, ...usual])).toEqual(usual);
    expect(views(after(project, { splitScenes: usual }), 45)).toEqual(
      views(recorded(), 45),
    );
  });

  it("counts for nothing while only one view is seen", () => {
    const alone = { time: 0, only: CAMERA } as const;
    const project = recorded({ splitScenes: [alone] });
    const odd = recorded({ splitScenes: [{ ...alone, closer: SCREEN }] });
    expect(views(odd, 5)).toEqual(views(project, 5));
  });

  it("follows whoever the view follows", () => {
    const parts = (x: number): SplitKeyframe["parts"] => [
      { x: 25, y: 50 },
      { x, y: 50, zoom: 120 },
    ];
    const splitKeyframes: SplitKeyframe[] = [
      { time: 0, parts: parts(60) },
      { time: 10, parts: parts(60) },
      { time: 12, parts: parts(90) },
      { time: 60, parts: parts(90) },
    ];
    const project = recorded({ splitKeyframes });
    const closer = after(project, {
      splitScenes: [{ time: 5, closer: CAMERA, zoom: 200 }],
    });
    for (const time of [6, 20])
      expect(views(closer, time)[1].x).toBeCloseTo(
        views(project, time)[1].x,
        0,
      );
    expect(views(closer, 6)[1].x).toBeLessThan(views(closer, 20)[1].x - 100);
  });

  it("is as much closer to somebody who is there alone", () => {
    const splitKeyframes: SplitKeyframe[] = [
      {
        time: 0,
        parts: [
          { x: 20, y: 50, zoom: 150 },
          { x: 80, y: 50, zoom: 150 },
        ],
      },
      { time: 10, parts: [{ x: 70, y: 40 }] },
      { time: 20, parts: [{ x: 70, y: 40 }] },
    ];
    const project = talk({ splitKeyframes });
    const next = after(project, zoomFrom(project, 5, range));
    const widths = (project: Project, time: number) =>
      views(project, time).map(({ crop }) => crop.sw);
    const [first, second] = widths(project, 6);
    const [closer, same] = widths(next, 6);
    expect(same).toBe(second);
    const by = first / closer;
    expect(by).toBeCloseTo(1.35, 1);
    const [before, now] = [project, next].map((of) => views(of, 15));
    expect(now).toHaveLength(1);
    expect(before[0].crop.sw / now[0].crop.sw).toBeCloseTo(by, 1);
    expect(now[0].x).toBeCloseTo(before[0].x, 0);
  });

  it("moves there while the view in the corner stays on top", () => {
    const closerAt = (view: 0 | 1, room: Partial<Project> = {}) =>
      recorded({
        aspect: "16:9",
        splitScenes: [
          { time: 10, closer: view, zoom: 200 },
          { time: 20, closer: view, zoom: 300 },
        ],
        ...room,
      });
    const other = { splitShape: 0, splitShape2: "frame" } as const;
    for (const [of, small] of [
      [closerAt(0), 1],
      [closerAt(1, { ...other, splitX: 75, splitX2: 25 }), 0],
    ] as const)
      for (const time of [10.25, 20.25]) {
        const { views: drawn, moving } = drawingAt(
          of,
          of,
          time,
          frameSize(of),
          range,
        );
        expect(moving).toBe(true);
        expect(drawn.map(({ place }) => !!place.radius)).toEqual([false, true]);
        const corner = views(of, time)[small];
        expect(drawn[1].crop.sx).toBeCloseTo(corner.crop.sx, 6);
        expect(drawn[1].crop.sw).toBeCloseTo(corner.crop.sw, 6);
        // Halfway between both, and neither there nor here.
        const [from, to] = [time - 0.3, time + 0.3].map(
          (time) => views(of, time)[small ? 0 : 1].crop.sw,
        );
        expect(drawn[0].crop.sw).toBeLessThan(from);
        expect(drawn[0].crop.sw).toBeGreaterThan(to);
      }
  });
});

describe("changing a closer look", () => {
  const scenes: Scene[] = [
    { time: 10, closer: SCREEN, zoom: 200 },
    { time: 20 },
  ];
  const project = recorded({ splitScenes: scenes });

  it("aims it by dragging, and only in this scene", () => {
    expect(waysToMove(project, { time: 5 })).toEqual({ x: false, y: false });
    expect(waysToMove(project, { time: 15 })).toEqual({ x: true, y: true });
    const by = { x: 0.2, y: 0.05 };
    const changes = movePicture(project, { time: 15, panel: SCREEN }, by);
    expect(Object.keys(changes)).toEqual(["splitScenes"]);
    expect(isAim(changes)).toBe(true);
    const next = after(project, changes);
    const [before, now] = [project, next].map((of) => views(of, 15));
    expect(before[0].crop.sx - now[0].crop.sx).toBeCloseTo(
      before[0].crop.sw * by.x,
      0,
    );
    expect(before[0].crop.sy - now[0].crop.sy).toBeGreaterThan(0);
    expect(now[1]).toEqual(before[1]);
    expect(next.splitScenes![1]).toEqual({ time: 20 });
    for (const time of [5, 25])
      expect(views(next, time)).toEqual(views(project, time));
  });

  it("leaves the other view to its usual settings", () => {
    const { splitScenes, ...changes } = movePicture(
      project,
      { time: 15, panel: CAMERA },
      { x: 0.1, y: 0 },
    );
    expect(splitScenes).toBeUndefined();
    expect(Object.keys(changes).sort()).toEqual(["splitX2", "splitY2"]);
    const wheel = zoomPicture(project, 1.2, CAMERA, 15);
    expect(wheel.splitZoom2).toBeCloseTo(120);
    expect(wheel.splitScenes).toBeUndefined();
  });

  it("zooms it with the wheel, but not beyond its place", () => {
    const zooms = [1.5, 5, 0.1].map(
      (factor) => zoomPicture(project, factor, SCREEN, 15).splitScenes![0].zoom,
    );
    expect(zooms).toEqual([300, 400, 100]);
    expect(sceneZoom(project, own(project, 15))).toEqual({
      zoom: 200,
      least: 100,
      whole: true,
    });
    const before = views(project, 15)[0];
    const next = after(project, zoomScene(project, own(project, 15), 320));
    expect(views(next, 15)[0].x).toBeCloseTo(before.x, 0);
  });

  it("looks closer at the other one instead", () => {
    const next = after(
      project,
      lookCloserAt(project, own(project, 15), CAMERA),
    );
    expect(next.splitScenes).toEqual([
      { time: 10, closer: CAMERA, zoom: 135 },
      { time: 20 },
    ]);
    const [screen, camera] = views(next, 15);
    const [usual, person] = views(recorded(), 15);
    expect(screen).toEqual(usual);
    expect(person.crop.sw / camera.crop.sw).toBeCloseTo(1.35, 1);
  });

  it("can be taken back", () => {
    const { splitScenes } = resetScene(project, own(project, 15));
    expect(splitScenes).toEqual([{ time: 10 }, { time: 20 }]);
    expect(tidyScenes(splitScenes!)).toEqual([]);
  });

  it("changes places along with its view", () => {
    const aimed = after(
      project,
      movePicture(project, { time: 15, panel: SCREEN }, { x: 0.2, y: 0.1 }),
    );
    const swapped = swapViews(aimed);
    expect(swapped.splitScenes![0]).toMatchObject({ closer: 1, zoom: 200 });
    const [first, second] = views(swapped, 15);
    const [screen, camera] = views(aimed, 15);
    expect(second.crop).toEqual(screen.crop);
    expect(first.crop).toEqual(camera.crop);
    expect(swapViews(swapped).splitScenes).toEqual(aimed.splitScenes);
  });

  it("looks at the same in every shape", () => {
    const aimed = after(
      project,
      movePicture(project, { time: 15, panel: SCREEN }, { x: 0.3, y: 0.1 }),
    );
    const [before] = views(aimed, 15);
    for (const aspect of SHAPES) {
      const [now] = views(keepAims(aimed, { ...aimed, aspect }), 15);
      expect(Math.abs(now.x - before.x), aspect).toBeLessThan(5);
      expect(Math.abs(now.y - before.y), aspect).toBeLessThan(5);
    }
  });

  it.each([0, 1] as const)("looks at the same in halves, too: %s", (view) => {
    const aimed = talk({
      splitScenes: [
        {
          time: 10,
          closer: view,
          zoom: 220,
          points: [{ time: 10, x: view ? 70 : 30, y: 45 }],
        },
      ],
    });
    const before = views(aimed, 15)[view];
    for (const aspect of SHAPES) {
      const next = keepAims(aimed, { ...aimed, aspect });
      const now = views(next, 15)[view];
      expect(Math.abs(now.x - before.x), aspect).toBeLessThan(5);
      expect(Math.abs(now.y - before.y), aspect).toBeLessThan(80);
      // Its width in a wide frame is not the one that it had in a tall one.
      if (aspect === "16:9")
        expect(next.splitScenes![0].points).not.toEqual(
          aimed.splitScenes![0].points,
        );
    }
  });

  it("survives a backup, and nothing else gets in", () => {
    const parse = (splitScenes: unknown) =>
      projectSchema.safeParse({ ...project, splitScenes });
    const back = parse(scenes);
    expect(back.success && back.data.splitScenes).toEqual(scenes);
    expect(parse([{ time: 1, closer: 2 }]).success).toBe(false);
    expect(parse([{ time: 1, closer: 1, zoom: 401 }]).success).toBe(false);
  });
});
