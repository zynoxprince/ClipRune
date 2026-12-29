import { describe, expect, it } from "vitest";
import {
  applyAppearance,
  ownSettings,
  projectForClip,
  styleOnly,
  withoutOwnSettings,
} from "../src/lib/appearance";
import { editSignature } from "../src/lib/edit-history";
import { clipInShape } from "../src/lib/export-shapes";
import { motionZoom } from "../src/lib/motion";
import { cropRect } from "../src/lib/pictures";
import { projectLimitError } from "../src/lib/project-limits";
import { projectSchema } from "../src/lib/project-schema";
import {
  aimAgain,
  comparedWithUsual,
  frameSize,
  isAim,
  isReshaped,
  keepAims,
  movePicture,
  ownSceneAt,
  resetScene,
  sceneZoom,
  stopFollowing,
  waysToMove,
  zoomFrom,
  zoomFromAt,
  zoomPicture,
  zoomScene,
  zoomTo,
} from "../src/lib/reframe";
import { showFrom, tidyScenes } from "../src/lib/scenes";
import {
  createProject,
  type Aspect,
  type Project,
  type Scene,
} from "../src/lib/types";
import { viewsAt } from "../src/lib/views";
import { recorded, SHAPES } from "./helpers/two-pictures";

const clip = { id: "a", title: "A", start: 0, end: 60 };
const film = (
  changes: Partial<Project> = {},
  [width, height] = [1920, 1080],
): Project => ({
  ...createProject("Talk", 60, "talk.mp4", width, height),
  clips: [clip],
  ...changes,
});
const own = (project: Project, time: number) => ownSceneAt(project, { time })!;
const LAYOUTS = ["fill", "fit", "card"] as const;
/** What is seen of the source, and how many times bigger than it is. */
function look(project: Project, time: number) {
  const frame = frameSize(project);
  const [{ place, focus, zoom, pictures }] = viewsAt(project, time, frame);
  const { sx, sy, sw, sh } = cropRect(pictures, project, place, focus, zoom);
  const scale = place.width / sw;
  return {
    ...{ place, sx, sy, sw, sh, scale },
    ...{ x: sx + sw / 2, y: sy + sh / 2 },
    /** The pixel of the source under a point of the frame. */
    under: (point: { x: number; y: number }) => ({
      x: sx + (point.x * frame.width - place.x) / scale,
      y: sy + (point.y * frame.height - place.y) / scale,
    }),
  };
}
const change = (project: Project, changes: Partial<Project>): Project => ({
  ...project,
  ...changes,
});

describe.each(LAYOUTS)("a closer look from some moment on, in %s", (mode) => {
  const project = film({ frameMode: mode, cropX: 40, cropZoom: 110 });
  const next = change(project, zoomFrom(project, 20, clip));

  it("begins there, and ends as usual", () => {
    expect(look(next, 19.9)).toMatchObject({ scale: look(project, 0).scale });
    expect(look(next, 20).scale).toBeGreaterThan(look(project, 20).scale * 1.3);
    expect(comparedWithUsual(next, own(next, 20))).toBe("closer");
    const usual = showFrom(next.cropScenes, 30, undefined, clip);
    expect(usual).toEqual([
      { time: 20, only: 0, zoom: expect.any(Number) },
      { time: 30 },
    ]);
    const ended = change(next, { cropScenes: usual });
    expect(look(ended, 30).scale).toBe(look(project, 30).scale);
    expect(own(ended, 30)).toBeUndefined();
  });

  it("can get closer and closer, up to a limit", () => {
    let closer = project;
    for (const time of [10, 20, 30, 40, 50])
      closer = change(closer, zoomFrom(closer, time, clip));
    const zooms = closer.cropScenes!.map(({ zoom }) => zoom!);
    expect(zooms).toEqual([...zooms].sort((a, b) => a - b));
    expect(zooms[0]).toBeLessThan(zooms[1]);
    expect(zooms.at(-1)).toBe(400);
  });

  it("is aimed by dragging it, and only then", () => {
    const by = { x: 0.1, y: 0 };
    const changes = movePicture(next, { time: 25 }, by);
    expect(Object.keys(changes)).toEqual(["cropScenes"]);
    expect(isAim(changes)).toBe(true);
    const moved = change(next, changes);
    const point = { x: 0.5, y: 0.5 };
    const dragged = { x: 0.6, y: 0.5 };
    const [before, now] = [next, moved].map((of) => look(of, 25));
    expect(now.under(dragged).x).toBeCloseTo(before.under(point).x, -1);
    // What is usually seen is the same as before.
    expect(look(moved, 10).sx).toBe(look(next, 10).sx);
    expect(Object.keys(movePicture(next, { time: 10 }, by)).sort()).toEqual([
      "cropX",
      "cropY",
    ]);
  });

  it("is zoomed with the wheel, and aimed again by sliders", () => {
    const changes = zoomPicture(next, 1.2, 0, 25);
    expect(Object.keys(changes)).toEqual(["cropScenes"]);
    const { zoom } = sceneZoom(next, own(next, 25));
    expect(changes.cropScenes![0].zoom! / zoom).toBeCloseTo(1.2, 1);
    expect(zoomPicture(next, 1.2, 0, 10)).toEqual({ cropZoom: 132 });
    const set = zoomScene(next, own(next, 25), 300);
    expect(set.cropScenes![0].zoom).toBe(300);
  });

  it("goes along with the pointer, whatever moves by itself", () => {
    const pushed = change(next, { motion: "push" });
    const moved = change(
      pushed,
      movePicture(pushed, { time: 58, clip }, { x: 0.1, y: 0 }),
    );
    const zoom = mode === "fit" ? 1 : motionZoom(pushed, 58, clip);
    if (mode !== "fit") expect(zoom).toBeGreaterThan(1.05);
    const [before, now] = [pushed, moved].map((of) => look(of, 58));
    // What a tenth of the frame shows, closer by as much as it has moved.
    const tenth = (0.1 * frameSize(project).width) / before.scale / zoom;
    expect(before.x - now.x).toBeCloseTo(tenth, -1);
    expect(tenth).toBeGreaterThan(15);
  });

  it("goes back to what is usual", () => {
    const { cropScenes } = resetScene(next, own(next, 25));
    expect(cropScenes).toEqual([{ time: 20 }]);
    expect(tidyScenes(cropScenes!)).toEqual([]);
  });
});

describe("a closer look at what somebody points at", () => {
  const points = [
    { x: 0.5, y: 0.5 },
    { x: 0.62, y: 0.45 },
    { x: 0.35, y: 0.55 },
  ];
  it.each(
    LAYOUTS.flatMap((frameMode) =>
      SHAPES.flatMap((aspect) =>
        // Without any zoom, heads would be in the middle rather than this.
        [100, 120].map((cropZoom) => ({ frameMode, aspect, cropZoom })),
      ),
    ),
  )(
    "brings it to the middle: $frameMode in $aspect, $cropZoom %",
    (settings) => {
      const project = film({ ...settings, cropX: 45 });
      const { place } = look(project, 5);
      const { width, height } = frameSize(project);
      const middle = {
        x: (place.x + place.width / 2) / width,
        y: (place.y + place.height / 2) / height,
      };
      for (const { x, y } of points) {
        // Somewhere in the picture, wherever that is in its frame.
        const point = {
          x: middle.x + ((x - 0.5) * place.width) / width,
          y: middle.y + ((y - 0.5) * place.height) / height,
        };
        const changes = zoomFromAt(project, { time: 5, clip }, point, clip);
        const next = change(project, changes);
        const [before, now] = [project, next].map((of) => look(of, 5));
        expect(now.scale).toBeGreaterThan(before.scale * 1.3);
        const meant = before.under(point);
        // It cannot go beyond the edges of the video.
        const within = (value: number, seen: number, all: number) =>
          Math.max(seen / 2, Math.min(all - seen / 2, value));
        expect(now.x).toBeCloseTo(within(meant.x, now.sw, 1920), -1);
        expect(now.y).toBeCloseTo(within(meant.y, now.sh, 1080), -1);
      }
    },
  );

  it.each<Aspect>(["9:16", "16:9"])(
    "is in one of both views, in %s",
    (aspect) => {
      const project = recorded({ aspect, splitShape: 0, clips: [clip] });
      const seen = (of: Project, panel: 0 | 1) => {
        const view = viewsAt(of, 5, frameSize(of))[panel];
        const { place, focus, zoom } = view;
        return { place, ...cropRect(of, of, place, focus, zoom) };
      };
      for (const panel of [0, 1] as const) {
        const { place, sx, sw } = seen(project, panel);
        const { width, height } = frameSize(project);
        const point = {
          x: (place.x + place.width * 0.6) / width,
          y: (place.y + place.height * 0.5) / height,
        };
        const next = change(
          project,
          zoomFromAt(project, { time: 5, clip, panel }, point, clip),
        );
        expect(next.splitScenes).toMatchObject([{ time: 5, closer: panel }]);
        const now = seen(next, panel);
        expect(now.sx + now.sw / 2).toBeCloseTo(sx + sw * 0.6, -1);
        // The other one stays as it is.
        expect(seen(next, panel ? 0 : 1)).toEqual(seen(project, panel ? 0 : 1));
      }
    },
  );

  it("turns to the other view if that is pointed at", () => {
    const project = recorded({ clips: [clip] });
    const first = change(project, zoomFrom(project, 5, clip, 0));
    const next = zoomFrom(first, 20, clip, 1);
    expect(next.splitScenes).toMatchObject([
      { time: 5, closer: 0 },
      { time: 20, closer: 1 },
    ]);
    // Without pointing at one of them, it goes on with the same one.
    expect(zoomFrom(first, 20, clip).splitScenes![1]).toMatchObject({
      closer: 0,
      zoom: 400,
    });
  });

  it("fills the frame again after all of it was seen", () => {
    const wide: Scene[] = [{ time: 0, only: 0, zoom: 10 }];
    const project = film({ cropScenes: wide, cropX: 20 });
    expect(comparedWithUsual(project, own(project, 5))).toBe("wider");
    const changes = zoomFromAt(
      project,
      { time: 10, clip },
      { x: 0.8, y: 0.5 },
      clip,
    );
    const next = change(project, changes);
    expect(next.cropScenes![1]).toMatchObject({ time: 10, zoom: 100 });
    expect(look(next, 10).place).toMatchObject({ x: 0, y: 0 });
    expect(look(next, 10).x).toBeCloseTo(1920 * 0.8, -1);
  });
});

describe("closer looks when everything else changes", () => {
  const aimed = (frameMode: Project["frameMode"]) => {
    const project = film({ frameMode, cropX: 50, cropY: 50 });
    const next = change(project, zoomFrom(project, 20, clip));
    return change(
      next,
      movePicture(next, { time: 25 }, { x: -0.15, y: -0.05 }),
    );
  };
  /** How many times closer than usual something is seen. */
  const closeness = (project: Project) => {
    const [plain, now] = [10, 25].map((time) => look(project, time).scale);
    return now / plain;
  };

  it.each(LAYOUTS)("looks at the same in every shape: %s", (mode) => {
    const project = aimed(mode);
    for (const aspect of SHAPES) {
      const next = keepAims(project, { ...project, aspect });
      expect(closeness(next), aspect).toBeCloseTo(closeness(project), 1);
      const [before, now] = [project, next].map((of) => look(of, 25));
      const within = (value: number, seen: number, all: number) =>
        Math.max(seen / 2, Math.min(all - seen / 2, value));
      expect(
        Math.abs(now.x - within(before.x, now.sw, 1920)),
        aspect,
      ).toBeLessThan(6);
      expect(
        Math.abs(now.y - within(before.y, now.sh, 1080)),
        aspect,
      ).toBeLessThan(6);
    }
  });

  it("stays closer than a crop that gets closer itself", () => {
    const project = aimed("fill");
    const next = zoomTo(project, 200);
    expect(closeness(next)).toBeCloseTo(closeness(project), 1);
    expect(next.cropScenes![0].zoom).toBeCloseTo(270, 0);
    // All of it is all of it, however close the crop is.
    const wide = film({ cropScenes: [{ time: 0, only: 0, zoom: 10 }] });
    expect(zoomTo(wide, 200).cropScenes).toEqual(wide.cropScenes);
  });

  it("goes along to another layout with one view", () => {
    const project = aimed("fill");
    for (const frameMode of ["fit", "card"] as const) {
      expect(isReshaped({ frameMode })).toBe(true);
      const next = keepAims(project, { ...project, frameMode });
      expect(closeness(next), frameMode).toBeCloseTo(closeness(project), 1);
      const back = keepAims(next, { ...next, frameMode: "fill" });
      expect(back.cropScenes![0].zoom).toBeCloseTo(
        project.cropScenes![0].zoom!,
        0,
      );
      expect(back.cropX).toBe(project.cropX);
    }
  });

  it("waits for its layout while another one is in use", () => {
    const project = aimed("fill");
    const split = keepAims(project, { ...project, frameMode: "split" });
    expect(split.cropScenes).toEqual(project.cropScenes);
    expect(split.splitScenes).toBeUndefined();
    const points = [{ time: 5, x: 80, y: 20 }];
    const splitScenes: Scene[] = [{ time: 5, only: 1, zoom: 150, points }];
    const used = { ...split, splitScenes };
    // One of both views says nothing about the only one, and never did.
    const back = { ...used, frameMode: "fill" } as const;
    expect(aimAgain(used, back)).toEqual({});
    expect(aimAgain(back, used)).toEqual({});
  });

  it("stays within its limits", () => {
    const looking = (zoom: number, cropZoom: number) =>
      film({ cropZoom, cropScenes: [{ time: 0, only: 0, zoom }] });
    expect(zoomTo(looking(380, 100), 200).cropScenes![0].zoom).toBe(400);
    expect(zoomTo(looking(25, 300), 100).cropScenes![0].zoom).toBe(10);
  });

  it("is as close to a camera alone, but not to a screen", () => {
    const only = (view: 0 | 1, aspect: Aspect) => {
      const scenes: Scene[] = [{ time: 5, only: view, zoom: 150 }];
      const project = recorded({ clips: [clip], splitScenes: scenes });
      const next = keepAims(project, { ...project, aspect });
      return next.splitScenes![0].zoom!;
    };
    for (const aspect of SHAPES) expect(only(1, aspect)).toBe(150);
    // All of a screen is a small part of an upright frame.
    expect(only(0, "16:9")).toBeGreaterThan(150);
  });

  it("is as close in a file of another shape", () => {
    for (const mode of LAYOUTS) {
      const project = aimed(mode);
      const other = clipInShape(project, clip, "1:1");
      const styled = projectForClip(project, other);
      expect(closeness(styled), mode).toBeCloseTo(closeness(project), 1);
    }
    // A tall video is seen as a whole in a wide frame.
    const tall = film({ cropY: 40 }, [1080, 1920]);
    const project = change(tall, zoomFrom(tall, 20, clip));
    const wide = projectForClip(project, clipInShape(project, clip, "16:9"));
    expect(wide.frameMode).toBe("fit");
    expect(closeness(wide)).toBeCloseTo(closeness(project), 1);
    expect(look(wide, 25).sh).toBeLessThan(look(wide, 10).sh);
  });

  it("stands still once the crop no longer follows anybody", () => {
    const follows = { follows: true, points: [{ time: 20, x: 70, y: 30 }] };
    const cropScenes: Scene[] = [
      { time: 20, only: 0, zoom: 150, ...follows },
      { time: 30, only: 0, zoom: 150, points: follows.points },
    ];
    const project = film({
      cropScenes,
      cropKeyframes: [
        { time: 0, x: 20, y: 50 },
        { time: 60, x: 80, y: 50 },
      ],
    });
    const changes = stopFollowing(project, 30);
    expect(changes).toMatchObject({ cropX: 50, cropY: 50, cropKeyframes: [] });
    expect(changes.cropScenes).toEqual([
      { time: 20, only: 0, zoom: 150 },
      cropScenes[1],
    ]);
    const plain = { ...project, cropScenes: [cropScenes[1]] };
    expect(stopFollowing(plain, 30)).not.toHaveProperty("cropScenes");
  });
});

describe("where a view can go", () => {
  it("is anywhere once it is close enough", () => {
    const at = { time: 5 };
    const ways = (project: Project) => waysToMove(project, at);
    const fitted = film({ frameMode: "fit" });
    expect(ways(fitted)).toEqual({ x: false, y: false });
    const closer = change(fitted, zoomFrom(fitted, 0, clip));
    // It is wider than the frame, and does not fill its height yet.
    expect(ways(closer)).toEqual({ x: true, y: false });
    const close = change(closer, zoomScene(closer, own(closer, 5), 150));
    expect(ways(close)).toEqual({ x: true, y: true });
    expect(ways({ ...close, demo: true })).toEqual({ x: false, y: false });
  });
});

describe("closer looks in a project", () => {
  const cropScenes: Scene[] = [
    { time: 10, only: 0, zoom: 200 },
    { time: 20, only: 0, zoom: 10, points: [{ time: 20, x: 5, y: 5 }] },
    { time: 30 },
  ];
  it("belong to one clip, and are no style of it", () => {
    const project = applyAppearance(
      film({ frameMode: "fit" }),
      { cropScenes, captionStyle: "glow" },
      "a",
    );
    const [styled] = project.clips;
    expect(projectForClip(project, styled).cropScenes).toEqual(cropScenes);
    expect(project.cropScenes).toBeUndefined();
    expect(ownSettings(styled, "picture", project)).toEqual({
      captionStyle: "glow",
    });
    expect(withoutOwnSettings(styled, "picture", project)).toEqual({
      cropScenes,
    });
    expect(styleOnly(styled.appearance!)).toEqual({ captionStyle: "glow" });
  });

  it("change in one step while they are aimed or zoomed", () => {
    const project = film();
    const seeing = (scenes: Scene[]) =>
      applyAppearance(project, { cropScenes: scenes }, "a");
    const before = seeing(cropScenes);
    const zoomed = [{ ...cropScenes[0], zoom: 220 }, ...cropScenes.slice(1)];
    const signature = editSignature(before, seeing(zoomed));
    expect(signature).toBeTruthy();
    const further = [{ ...cropScenes[0], zoom: 230 }, ...cropScenes.slice(1)];
    expect(editSignature(seeing(zoomed), seeing(further))).toBe(signature);
    // Another one, or one more of them, is a step of its own.
    const other = cropScenes.map((scene, index) =>
      index === 1 ? { ...scene, zoom: 90 } : scene,
    );
    expect(editSignature(before, seeing(other))).not.toBe(signature);
    expect(editSignature(before, seeing(cropScenes.slice(1)))).toBeNull();
    // A crop takes them along when it gets closer.
    const steps = [120, 125, 130].map((zoom) => zoomTo(before, zoom));
    const slide = editSignature(steps[0], steps[1]);
    expect(slide).toBeTruthy();
    expect(editSignature(steps[1], steps[2])).toBe(slide);
    // The same goes for a zoom that only this clip has.
    const own = [120, 125, 130].map((zoom) => zoomTo(before, zoom, "a"));
    expect(own[0].cropZoom).toBeUndefined();
    const first = editSignature(own[0], own[1]);
    expect(first).toBeTruthy();
    expect(editSignature(own[1], own[2])).toBe(first);
  });

  it("survive a backup, and nothing else gets in", () => {
    const parse = (scenes: unknown) => {
      const appearance = { cropScenes: scenes as Scene[] };
      return projectSchema.safeParse(
        film({ clips: [{ ...clip, appearance }] }),
      );
    };
    const back = parse(cropScenes);
    expect(back.success).toBe(true);
    expect(JSON.stringify(back.data!.clips[0].appearance)).toBe(
      JSON.stringify({ cropScenes }),
    );
    for (const wrong of [
      [{ time: 1, only: 1 }],
      [{ time: 1, only: 0, zoom: 401 }],
      [{ time: 1, only: 0, zoom: 9 }],
      [{ time: 2 }, { time: 1 }],
      [{ time: -1 }],
      Array.from({ length: 501 }, (_, time) => ({ time: time / 10 })),
    ])
      expect(parse(wrong).success, JSON.stringify(wrong[0])).toBe(false);
    // Which one of two views is closer says nothing where there is only one.
    const odd = parse([{ time: 1, only: 0, closer: 1 }]);
    expect(odd.success && odd.data.clips[0].appearance!.cropScenes).toEqual([
      { time: 1, only: 0 },
    ]);
  });

  it("have limits that are said in words", () => {
    const limit = (scenes: Scene[]) =>
      projectLimitError(applyAppearance(film(), { cropScenes: scenes }, "a"));
    expect(limit(cropScenes)).toBeUndefined();
    expect(
      limit(Array.from({ length: 501 }, (_, at) => ({ time: at / 10 }))),
    ).toContain("What is seen in a clip can change up to 500 times.");
    expect(limit([{ time: 61 }])).toContain(
      "What is seen can only change within the source video.",
    );
  });
});
