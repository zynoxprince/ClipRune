import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { editSignature } from "../src/lib/edit-history";
import { cropRect } from "../src/lib/pictures";
import {
  aimAt,
  aimOf,
  frameSize,
  isAim,
  comparedWithUsual,
  isReshaped,
  keepAims,
  ownSceneAt,
  movePicture,
  lookCloserAt,
  resetScene,
  sceneZoom,
  stopFollowing,
  swapViews,
  waysToMove,
  zoomFrom,
  zoomPicture,
  zoomScene,
  zoomTo,
} from "../src/lib/reframe";
import { moveScene, showFrom } from "../src/lib/scenes";
import { splitPlaces, type LoneScene } from "../src/lib/split-view";
import {
  createProject,
  type CropKeyframe,
  type Project,
  type Scene,
} from "../src/lib/types";
import { recorded, SHAPES } from "./helpers/two-pictures";

const [SCREEN, CAMERA] = [0, 1] as const;
const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two people", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  ...changes,
});
/** What is seen of the source at some time, if only one view is. */
function seen(project: Project, time: number) {
  const { width, height } = frameSize(project);
  const views = splitPlaces(project, time, width, height);
  expect(views).toHaveLength(1);
  const [{ place, focus, zoom }] = views;
  const { sx, sy, sw, sh } = cropRect(project, project, place, focus, zoom);
  return { sx, sy, sw, sh, x: sx + sw / 2, y: sy + sh / 2, place };
}
const after = (project: Project, changes: Partial<Project>): Project => ({
  ...project,
  ...changes,
});
const sceneAt = (project: Project, time: number) =>
  ownSceneAt(project, { time })!;

describe("dragging the only view", () => {
  const scenes: Scene[] = [
    { time: 10, only: CAMERA },
    { time: 20, only: SCREEN, zoom: 200 },
    { time: 30 },
  ];

  it("keeps what was grabbed under the pointer, in this scene only", () => {
    const project = recorded({ splitScenes: scenes });
    for (const time of [12, 25]) {
      const before = seen(project, time);
      const by = { x: 0.1, y: 0.02 };
      const changes = movePicture(project, { time }, by);
      expect(Object.keys(changes)).toEqual(["splitScenes"]);
      expect(isAim(changes)).toBe(true);
      const now = seen(after(project, changes), time);
      expect(before.sx - now.sx).toBeCloseTo(before.sw * by.x, -1);
      const others = changes.splitScenes!.filter(
        (scene, index) => scene !== scenes[index],
      );
      expect(others).toHaveLength(1);
      expect(others[0].points).toHaveLength(1);
    }
  });

  it("changes nothing about both views while they share the frame", () => {
    const project = recorded({ splitScenes: scenes });
    expect(
      movePicture(project, { time: 5, panel: 1 }, { x: 0.1, y: 0 }),
    ).toEqual({ splitX2: expect.any(Number), splitY2: expect.any(Number) });
    expect(ownSceneAt(project, { time: 5 })).toBeUndefined();
    expect(ownSceneAt(project, { time: 35 })).toBeUndefined();
    expect(
      ownSceneAt({ ...project, frameMode: "fill" }, { time: 12 }),
    ).toBeUndefined();
  });

  it("has nothing to move where all of it is seen", () => {
    const project = recorded({ splitScenes: [{ time: 0, only: SCREEN }] });
    expect(waysToMove(project, { time: 5 })).toEqual({ x: false, y: false });
    const camera = recorded({ splitScenes: [{ time: 0, only: CAMERA }] });
    expect(waysToMove(camera, { time: 5 })).toEqual({ x: true, y: false });
  });

  it("takes over from whoever it followed", () => {
    const points: CropKeyframe[] = [
      { time: 10, x: 60, y: 50 },
      { time: 13, x: 60, y: 50 },
      { time: 15, x: 80, y: 50 },
    ];
    const project = recorded({
      splitScenes: [{ time: 10, only: CAMERA, points, follows: true }],
    });
    // Where it stands still, all of that stretch moves.
    const still = movePicture(project, { time: 11 }, { x: -0.05, y: 0 });
    const [scene] = still.splitScenes!;
    expect(scene.follows).toBeFalsy();
    expect(scene.points!.map(({ time }) => time)).toEqual([10, 13, 15]);
    expect(scene.points![0].x).toBeGreaterThan(60);
    expect(scene.points![1].x).toBe(scene.points![0].x);
    expect(scene.points![2]).toEqual(points[2]);
    // On its way, it gets there at this moment.
    const moving = movePicture(project, { time: 14 }, { x: -0.05, y: 0 });
    expect(moving.splitScenes![0].points).toHaveLength(4);
    expect(moving.splitScenes![0].points![2].time).toBeCloseTo(14);
  });

  it("goes by the room it has beside a picture", () => {
    const project = talk({ splitScenes: [{ time: 0, only: 0, zoom: 200 }] });
    const pictured = (half: boolean) => {
      const { splitScenes } = movePicture(
        project,
        { time: 5, half },
        { x: 0.1, y: 0 },
      );
      return splitScenes![0].points![0].x;
    };
    // Half of an upright frame shows more of a wide video, from as far away.
    expect(pictured(true)).not.toBe(pictured(false));
  });
});

describe("aiming it with numbers", () => {
  it("tells where the picture is aimed, and aims it somewhere else", () => {
    const project = recorded({ splitScenes: [{ time: 0, only: CAMERA }] });
    expect(aimOf(project, { time: 5 }).x).toBeCloseTo(75, 0);
    const changes = aimAt(project, { time: 5 }, { x: 60, y: 30 });
    expect(changes.splitScenes).toEqual([
      { time: 0, only: CAMERA, points: [{ time: 0, x: 60, y: 30 }] },
    ]);
    expect(aimOf(after(project, changes), { time: 9 })).toMatchObject({
      x: 60,
      y: 30,
    });
  });

  it("does the same for a crop, and for one of two views", () => {
    const crop = talk({ frameMode: "fill" });
    expect(aimOf(crop, { time: 5 })).toEqual({ x: 50, y: 50 });
    expect(aimAt(crop, { time: 5 }, { x: 20, y: 40 })).toEqual({
      cropX: 20,
      cropY: 40,
    });
    const split = talk({ splitX2: 80, splitY2: 45 });
    expect(aimOf(split, { time: 5, panel: 1 })).toMatchObject({ x: 80, y: 45 });
    expect(aimAt(split, { time: 5, panel: 1 }, { x: 90, y: 10 })).toEqual({
      splitX2: 90,
      splitY2: 10,
    });
  });
});

describe("looking closer from some moment on", () => {
  const range = { start: 0 };

  it("shows twice as much of a screen, and what was in its middle", () => {
    const project = recorded({ splitScenes: [{ time: 10, only: SCREEN }] });
    const before = seen(project, 20);
    expect(before.sw).toBeCloseTo(1600, -1);
    const next = after(project, zoomFrom(project, 20, range));
    expect(next.splitScenes!.map(({ time }) => time)).toEqual([10, 20]);
    expect(seen(next, 19)).toEqual(before);
    const closer = seen(next, 21);
    expect(before.sw / closer.sw).toBeCloseTo(2, 1);
    expect(closer.x).toBeCloseTo(before.x, 0);
    expect(closer.y).toBeCloseTo(before.y, 0);
    expect(comparedWithUsual(next, sceneAt(next, 19))).toBe("same");
    expect(comparedWithUsual(next, sceneAt(next, 21))).toBe("closer");
    // Closer and closer, but not without an end.
    let deep = next;
    for (let time = 22; time < 40; time += 2)
      deep = after(deep, zoomFrom(deep, time, range));
    expect(sceneZoom(deep, sceneAt(deep, 39)).zoom).toBe(400);
  });

  it("comes less close to a face than to a screen", () => {
    const project = recorded({ splitScenes: [{ time: 10, only: CAMERA }] });
    const next = after(project, zoomFrom(project, 20, range));
    expect(seen(project, 20).sw / seen(next, 20).sw).toBeCloseTo(1.35, 1);
  });

  it("goes on from where somebody aimed it", () => {
    const points = [
      { time: 10, x: 10, y: 20 },
      { time: 30, x: 40, y: 80 },
    ];
    const project = talk({
      splitScenes: [{ time: 10, only: 0, zoom: 150, points }],
    });
    const before = seen(project, 20);
    const next = after(project, zoomFrom(project, 20, range));
    expect(next.splitScenes![0]).toEqual(project.splitScenes![0]);
    expect(next.splitScenes![1].points).toHaveLength(1);
    const closer = seen(next, 25);
    expect(closer.x).toBeCloseTo(before.x, -1);
    expect(closer.y).toBeCloseTo(before.y, -1);
    expect(closer.sw).toBeLessThan(before.sw);
  });

  it("lets a view that follows somebody be aimed again", () => {
    const points = [{ time: 10, x: 60, y: 50 }];
    const project = recorded({
      splitScenes: [{ time: 10, only: CAMERA, points, follows: true }],
    });
    const { splitScenes } = zoomFrom(project, 20, range);
    expect(splitScenes![1]).toEqual({
      time: 20,
      only: CAMERA,
      zoom: expect.any(Number),
    });
  });

  it("takes the place of the look that began just now", () => {
    const project = recorded({ splitScenes: [{ time: 10, only: SCREEN }] });
    const { splitScenes } = zoomFrom(project, 10.1, range);
    expect(splitScenes).toEqual([
      { time: 10, only: SCREEN, zoom: expect.any(Number) },
    ]);
  });

  it("is not closer because of a zoom that shows all of it", () => {
    const project = recorded({
      splitScenes: [{ time: 10, only: SCREEN, zoom: 10 }],
    });
    expect(comparedWithUsual(project, sceneAt(project, 12))).not.toBe("closer");
  });
});

describe("zooming the only view", () => {
  it.each(SHAPES)("keeps what is in its middle there in %s", (aspect) => {
    const points = [{ time: 0, x: 40, y: 45 }];
    const project = talk({
      aspect,
      splitScenes: [{ time: 0, only: 0, zoom: 150, points }],
    });
    const before = seen(project, 5);
    const closer = after(project, zoomScene(project, sceneAt(project, 5), 300));
    const now = seen(closer, 5);
    expect(now.sh).toBeCloseTo(before.sh / 2, -1);
    expect(Math.abs(now.x - before.x)).toBeLessThan(2);
    expect(Math.abs(now.y - before.y)).toBeLessThan(2);
  });

  it("goes from all of it to as close as possible", () => {
    const project = talk({ splitScenes: [{ time: 0, only: 0 }] });
    const zoomed = (percent: number) => {
      const next = after(
        project,
        zoomScene(project, sceneAt(project, 0), percent),
      );
      return {
        stored: next.splitScenes![0].zoom,
        ...sceneZoom(next, sceneAt(next, 0)),
      };
    };
    expect(sceneZoom(project, sceneAt(project, 0))).toEqual({
      zoom: 100,
      least: 32,
      whole: false,
    });
    expect(zoomed(250)).toMatchObject({ stored: 250, zoom: 250 });
    expect(zoomed(999)).toMatchObject({ stored: 400, zoom: 400 });
    expect(zoomed(50)).toMatchObject({ stored: 50, zoom: 50 });
    // It is all there, whatever shape a video gets later.
    expect(zoomed(32)).toMatchObject({ stored: 10, zoom: 32 });
    expect(zoomed(1)).toMatchObject({ stored: 10, zoom: 32 });
    // What a slider says is never less than where it ends.
    const square = talk({
      aspect: "1:1",
      splitScenes: [{ time: 0, only: 0, zoom: 10 }],
    });
    expect(sceneZoom(square, sceneAt(square, 0))).toMatchObject({
      zoom: 57,
      least: 57,
    });
  });

  it("fills every frame with somebody who fills this one", () => {
    const wide = talk({ aspect: "16:9", splitScenes: [{ time: 0, only: 0 }] });
    const [scene] = zoomScene(wide, sceneAt(wide, 0), 100).splitScenes!;
    expect(scene.zoom).toBe(100);
    const screen = recorded({
      aspect: "16:9",
      splitScenes: [{ time: 0, only: SCREEN, zoom: 200 }],
    });
    const all = zoomScene(screen, sceneAt(screen, 0), 100).splitScenes![0];
    expect(all.zoom).toBe(10);
  });

  it("happens with the wheel wherever there is only one", () => {
    const project = recorded({
      splitScenes: [{ time: 10, only: CAMERA }, { time: 20 }],
    });
    const { splitScenes } = zoomPicture(project, 1.5, 1, 12);
    expect(splitScenes).toEqual([
      { time: 10, only: CAMERA, zoom: 150 },
      { time: 20 },
    ]);
    expect(zoomPicture(project, 1.5, 1, 5)).toMatchObject({ splitZoom2: 150 });
  });

  it("can be taken back, with every aim", () => {
    const scenes: Scene[] = [
      { time: 5, only: 0, zoom: 120 },
      {
        time: 10,
        only: 1,
        zoom: 200,
        points: [{ time: 10, x: 1, y: 2 }],
        follows: true,
      },
    ];
    const project = talk({ splitScenes: scenes });
    expect(resetScene(project, sceneAt(project, 12)).splitScenes).toEqual([
      scenes[0],
      { time: 10, only: 1 },
    ]);
  });
});

describe("scenes with everything else that changes", () => {
  const aimed: LoneScene = {
    time: 10,
    only: 0,
    zoom: 200,
    points: [{ time: 10, x: 30, y: 40 }],
  };

  it("look at the same in every shape", () => {
    const project = talk({ splitScenes: [aimed] });
    const before = seen(project, 12);
    for (const aspect of SHAPES) {
      expect(isReshaped({ aspect })).toBe(true);
      const now = seen(keepAims(project, { ...project, aspect }), 12);
      expect(Math.abs(now.x - before.x)).toBeLessThan(3);
      // A wide frame shows less from top to bottom, and has to stay inside.
      expect(Math.abs(now.y - before.y)).toBeLessThan(200);
    }
    // Without an aim of its own, there is nothing to turn into another one.
    const plain = talk({ splitScenes: [{ time: 10, only: 0 }] });
    expect(keepAims(plain, { ...plain, aspect: "1:1" }).splitScenes).toBe(
      plain.splitScenes,
    );
  });

  it("belong to their clip, also when only that is reshaped", () => {
    const clip = { id: "a", title: "A", start: 0, end: 30 };
    const project: Project = {
      ...talk(),
      clips: [{ ...clip, appearance: { splitScenes: [aimed] } }],
    };
    for (const clipId of ["a", undefined]) {
      const next = zoomTo(project, 200, clipId);
      expect(next.splitScenes).toBeUndefined();
      const [before, now] = [project, next].map(
        (of) => projectForClip(of, of.clips[0]).splitScenes![0],
      );
      // The zoom of the clip is for what both views show.
      expect(now).toEqual(before);
    }
    const wide = keepAims(
      project,
      applyAppearance(project, { aspect: "16:9" }),
    );
    expect(wide.splitScenes).toBeUndefined();
    expect(wide.clips[0].appearance!.splitScenes![0].points).not.toEqual(
      aimed.points,
    );
  });

  it("stop following with both views, except where somebody aimed", () => {
    const follows: Scene = {
      time: 20,
      only: 1,
      zoom: 150,
      points: [
        { time: 20, x: 10, y: 50 },
        { time: 25, x: 60, y: 50 },
      ],
      follows: true,
    };
    const project = talk({
      splitKeyframes: [
        {
          time: 0,
          parts: [
            { x: 10, y: 50 },
            { x: 80, y: 50 },
          ],
        },
        {
          time: 30,
          parts: [
            { x: 20, y: 50 },
            { x: 90, y: 50 },
          ],
        },
      ],
      splitScenes: [aimed, follows, { time: 28 }],
    });
    // While only one is seen, both stay where they are behind the scenes.
    const { splitScenes, ...views } = stopFollowing(project, 15);
    expect(views).toMatchObject({
      splitKeyframes: [],
      splitX: 15,
      splitX2: 85,
    });
    expect(splitScenes).toEqual([
      aimed,
      { time: 20, only: 1, zoom: 150 },
      { time: 28 },
    ]);
    const plain = { ...project, splitScenes: [aimed] };
    expect(stopFollowing(plain, 15)).not.toHaveProperty("splitScenes");
  });

  it("show the same person after both have changed places", () => {
    const project = talk({
      splitX: 10,
      splitX2: 90,
      splitScenes: [{ time: 5, only: 0 }, aimed, { time: 20 }],
    });
    const swapped = swapViews(project);
    expect(swapped.splitScenes).toEqual([
      { time: 5, only: 1 },
      { ...aimed, only: 1 },
      { time: 20 },
    ]);
    for (const time of [7, 12])
      expect(seen(swapped, time)).toEqual(seen(project, time));
  });

  it("are all that a clip has of its own after everybody swapped", () => {
    const clip = { id: "a", title: "A", start: 0, end: 30 };
    const project: Project = {
      ...talk({ splitX: 10, splitX2: 90 }),
      clips: [{ ...clip, appearance: { splitScenes: [{ time: 5, only: 0 }] } }],
    };
    const all = swapViews(project);
    expect(all).toMatchObject({ splitX: 90, splitX2: 10 });
    expect(all.clips[0].appearance).toEqual({
      splitScenes: [{ time: 5, only: 1 }],
    });
    // Only this one: it needs everything that is different now.
    const one = swapViews(project, "a");
    expect(one).toMatchObject({ splitX: 10, splitX2: 90 });
    expect(one.clips[0].appearance).toMatchObject({
      splitX: 90,
      splitX2: 10,
      splitScenes: [{ time: 5, only: 1 }],
    });
  });
});

describe("undoing changes to one scene", () => {
  const clip = { id: "a", title: "A", start: 0, end: 30 };
  const scenes: Scene[] = [
    { time: 5, only: CAMERA },
    { time: 15, only: SCREEN, zoom: 200 },
    { time: 20 },
  ];
  const project: Project = {
    ...recorded(),
    clips: [{ ...clip, appearance: { splitScenes: scenes } }],
  };
  const own = (of: Project) => projectForClip(of, of.clips[0]);
  const change = (
    of: Project,
    edit: (settings: Project) => Partial<Project>,
  ): Project => applyAppearance(of, edit(own(of)), "a");
  const drag = (of: Project, time: number, x = 0.05) =>
    change(of, (settings) => movePicture(settings, { time }, { x, y: 0 }));
  const zoom = (of: Project, time: number, percent: number) =>
    change(of, (settings) =>
      zoomScene(settings, ownSceneAt(settings, { time })!, percent),
    );

  it("keeps one drag together, and one zoom", () => {
    const first = drag(project, 7);
    const second = drag(first, 7);
    expect(editSignature(project, first)).toBe("clip:a:scene@5:aim");
    expect(editSignature(first, second)).toBe("clip:a:scene@5:aim");
    const closer = zoom(second, 7, 130);
    const evenCloser = zoom(closer, 7, 180);
    expect(editSignature(second, closer)).toBe("clip:a:scene@5:zoom");
    // Zooming also moves what it is aimed at.
    expect(evenCloser.clips[0].appearance!.splitScenes![0].points).not.toEqual(
      closer.clips[0].appearance!.splitScenes![0].points,
    );
    expect(editSignature(closer, evenCloser)).toBe("clip:a:scene@5:zoom");
    expect(editSignature(project, drag(project, 16))).toBe(
      "clip:a:scene@15:aim",
    );
  });

  it("takes every other change back on its own", () => {
    const shown = (time: number, only?: 0 | 1) =>
      change(project, ({ splitScenes }) => ({
        splitScenes: showFrom(splitScenes, time, only, clip),
      }));
    expect(editSignature(project, shown(10, SCREEN))).toBeNull();
    expect(editSignature(project, shown(15))).toBeNull();
    expect(editSignature(project, shown(15, CAMERA))).toBeNull();
    const reset = change(project, (settings) =>
      resetScene(settings, ownSceneAt(settings, { time: 16 })!),
    );
    expect(reset.clips[0].appearance!.splitScenes![1]).toEqual({
      time: 15,
      only: SCREEN,
    });
  });

  it("tells a closer look at one of both views from aiming it", () => {
    const closer = change(project, (settings) =>
      zoomFrom(settings, 22, settings.clips[0]),
    );
    expect(own(closer).splitScenes![3]).toMatchObject({ closer: SCREEN });
    expect(editSignature(project, closer)).toBeNull();
    const aimed = drag(closer, 25);
    expect(editSignature(closer, aimed)).toBe("clip:a:scene@22:aim");
    expect(editSignature(aimed, drag(aimed, 25))).toBe("clip:a:scene@22:aim");
    const other = change(closer, (settings) =>
      lookCloserAt(settings, ownSceneAt(settings, { time: 25 })!, CAMERA),
    );
    expect(own(other).splitScenes![3]).toMatchObject({ closer: CAMERA });
    expect(editSignature(closer, other)).toBeNull();
  });

  it("does not take moving a scene for aiming it", () => {
    const aimed = drag(project, 7);
    const later = change(aimed, ({ splitScenes }) => ({
      splitScenes: moveScene(splitScenes!, 0, 8, clip),
    }));
    expect(later.clips[0].appearance!.splitScenes![0].time).toBe(8);
    expect(editSignature(aimed, later)).toBeNull();
  });

  it("keeps the room for both views together, whatever scenes do", () => {
    const close = applyAppearance(project, { splitZoom2: 300 }, "a");
    const aimed = drag(close, 7);
    const room = (from: Project, splitShape: number) =>
      keepAims(from, applyAppearance(from, { splitShape }, "a"), "a");
    const first = room(aimed, 1.2);
    // From as near as beside the other view, it shows more or less now.
    expect(own(first).splitScenes).not.toEqual(own(aimed).splitScenes);
    expect(editSignature(aimed, first)).toBe("clip:a:splitShape");
    expect(editSignature(first, room(first, 1.1))).toBe("clip:a:splitShape");
  });
});
