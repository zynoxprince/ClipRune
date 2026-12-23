import { describe, expect, it } from "vitest";
import { PLAIN_ARTWORK } from "../src/lib/artwork";
import { HEAD_HEIGHT } from "../src/lib/crop-motion";
import { pictureArea } from "../src/lib/picture-area";
import { cropRect } from "../src/lib/pictures";
import { frameSize, zoomFrom } from "../src/lib/reframe";
import {
  ASPECTS,
  createProject,
  type Project,
  type Scene,
} from "../src/lib/types";
import { ownZoom, viewsAt, type Room } from "../src/lib/views";
import { CAMERA_AT, recorded, SHAPES } from "./helpers/two-pictures";

const range = { start: 0, end: 60 };
const film = (changes: Partial<Project> = {}, [width, height] = [1920, 1080]) =>
  ({
    ...createProject("Talk", 60, "talk.mp4", width, height),
    ...changes,
  }) satisfies Project;
/** The only view, with the pixels of the source that it shows. */
function look(project: Project, time = 5, room: Room = frameSize(project)) {
  const views = viewsAt(project, time, room);
  expect(views).toHaveLength(1);
  const [{ place, focus, zoom, pictures }] = views;
  const { sx, sy, sw, sh } = cropRect(pictures, project, place, focus, zoom);
  return { place, focus, sx, sy, sw, sh, x: sx + sw / 2, y: sy + sh / 2 };
}
const scene = (changes: Omit<Scene, "time" | "only"> = {}): Scene => ({
  time: 0,
  only: 0,
  ...changes,
});
const closer = (project: Project, time = 0): Project => ({
  ...project,
  ...zoomFrom(project, time, range),
});
const cases = (["fill", "fit", "card"] as const).flatMap((frameMode) =>
  SHAPES.map((aspect) => ({ frameMode, aspect })),
);

describe("a look of its own in $frameMode", () => {
  it.each(cases)(
    "is the usual one without any wish: $frameMode in $aspect",
    ({ frameMode, aspect }) => {
      const project = film({ frameMode, aspect, cropX: 30, cropZoom: 120 });
      const usual = look(project);
      expect(look({ ...project, cropScenes: [{ time: 0 }] })).toEqual(usual);
      const own = look({ ...project, cropScenes: [scene()] });
      for (const side of ["sx", "sy", "sw", "sh"] as const)
        expect(Math.abs(own[side] - usual[side]), side).toBeLessThan(3);
      for (const side of ["x", "y", "width", "height"] as const)
        expect(
          Math.abs(own.place[side] - usual.place[side]),
          side,
        ).toBeLessThan(1);
    },
  );

  it.each(cases)(
    "gets closer to the same middle: $frameMode in $aspect",
    ({ frameMode, aspect }) => {
      const project = film({
        ...{ frameMode, aspect },
        // Closer than all of the height, so that it can go up and down.
        ...{ cropX: 40, cropY: 45, cropZoom: 120 },
      });
      const next = closer(project);
      expect(next.cropScenes).toEqual([
        { time: 0, only: 0, zoom: expect.any(Number) },
      ]);
      const [before, now] = [look(project), look(next)];
      const scale = ({ place, sw }: typeof before) => place.width / sw;
      expect(scale(now) / scale(before)).toBeCloseTo(
        frameMode === "fit" ? 2 : 1.35,
        1,
      );
      expect(Math.abs(now.x - before.x)).toBeLessThan(3);
      expect(Math.abs(now.y - before.y)).toBeLessThan(3);
      // It is never stretched.
      const { width, height } = now.place;
      expect(now.sw / now.sh / (width / height)).toBeCloseTo(1, 2);
    },
  );

  it("belongs to the layouts with one view, and to a split screen its own", () => {
    const cropScenes = [scene({ zoom: 200 })];
    const splitScenes: Scene[] = [{ time: 0, only: 1, zoom: 150 }];
    const both = { cropScenes, splitScenes };
    const usual = film({ aspect: "1:1" });
    expect(look({ ...usual, ...both })).toEqual(look({ ...usual, cropScenes }));
    const split = { ...usual, frameMode: "split" } as const;
    expect(look({ ...split, ...both })).toEqual(
      look({ ...split, splitScenes }),
    );
    expect(viewsAt({ ...split, cropScenes }, 5, frameSize(split))).toHaveLength(
      2,
    );
  });

  it("follows where the crop goes", () => {
    const project = film({
      cropKeyframes: [
        { time: 0, x: 20, y: 50 },
        { time: 10, x: 20, y: 50 },
        { time: 12, x: 80, y: 50 },
      ],
    });
    const next = closer(project);
    for (const time of [5, 11, 20])
      expect(look(next, time).x).toBeCloseTo(look(project, time).x, 0);
  });

  it("goes its own way with points of its own", () => {
    const points = [
      { time: 0, x: 10, y: 20 },
      { time: 10, x: 90, y: 80 },
    ];
    const next = film({ cropScenes: [scene({ zoom: 200, points })] });
    const [start, end] = [look(next, 0), look(next, 10)];
    const [across, down] = [1920 - start.sw, 1080 - start.sh];
    expect(start.sx).toBeCloseTo(across * 0.1, 0);
    expect(start.sy).toBeCloseTo(down * 0.2, 0);
    expect(end.sx).toBeCloseTo(across * 0.9, 0);
    expect(end.sy).toBeCloseTo(down * 0.8, 0);
  });
});

describe("all of the picture where it usually fills the frame", () => {
  it.each(SHAPES)("is in the middle of the frame, in %s", (aspect) => {
    const project = film({
      aspect,
      cropX: 10,
      cropScenes: [scene({ zoom: 10 })],
    });
    const { width, height } = frameSize(project);
    const { place, sx, sy, sw, sh } = look(project);
    // Places are in whole pixels.
    for (const [left, all] of [
      [sx, 1920 - sw],
      [sy, 1080 - sh],
    ]) {
      expect(left).toBeLessThan(2);
      expect(all).toBeLessThan(4);
    }
    const middle = [place.x + place.width / 2, place.y + place.height / 2];
    expect(Math.abs(middle[0] - width / 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(middle[1] - height / 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(place.width / place.height - 16 / 9)).toBeLessThan(0.01);
  });

  it("is one of both pictures in a recording with two", () => {
    const camera = recorded({
      frameMode: "fill",
      cropX: 75,
      cropScenes: [scene({ zoom: 10 })],
    });
    const { sx, sw, place } = look(camera);
    expect(Math.abs(sx - 2500 * CAMERA_AT)).toBeLessThan(3);
    expect(Math.abs(sx + sw - 2500)).toBeLessThan(3);
    // Its picture is a square.
    expect(Math.abs(place.width - place.height)).toBeLessThan(2);
    const near = look(closer({ ...camera, cropScenes: [] }));
    expect(near.sx).toBeGreaterThan(2500 * CAMERA_AT);
    expect(near.sx + near.sw).toBeLessThan(2500);
  });
});

describe("how close a view is", () => {
  const zoomIn = (project: Project, zoom?: number) =>
    ownZoom(project, { time: 5, only: 0, zoom }, frameSize(project));

  it("counts in shares of what fills the frame", () => {
    const share = ASPECTS["9:16"] / (16 / 9);
    expect(zoomIn(film())).toMatchObject({ zoom: 1, whole: false });
    expect(zoomIn(film()).least).toBeCloseTo(share);
    expect(zoomIn(film({ cropZoom: 150 })).zoom).toBeCloseTo(1.5);
    const fitted = zoomIn(film({ frameMode: "fit" }));
    expect(fitted.zoom).toBeCloseTo(share, 2);
    expect(fitted).toMatchObject({ whole: true });
    expect(zoomIn(film(), 10).zoom).toBeCloseTo(share);
    expect(zoomIn(film({ frameMode: "fit" }), 240).zoom).toBeCloseTo(2.4);
  });

  it("is never less than what fills a card", () => {
    const card = film({ frameMode: "card", cardShape: "1:1", cropZoom: 130 });
    expect(zoomIn(card)).toEqual({ zoom: 1.3, least: 1, whole: false });
    expect(zoomIn(card, 10).zoom).toBe(1);
  });
});

describe("a card that something is seen closer in", () => {
  it.each(SHAPES)("stays where it is, in %s", (aspect) => {
    const project = film({ frameMode: "card", aspect, cardShape: "4:5" });
    const { width, height } = frameSize(project);
    const { radius, ...place } = look(closer(project)).place;
    expect(place).toEqual(pictureArea(project, width, height));
    expect(radius).toBeCloseTo(Math.min(place.width, place.height) * 0.055);
    expect(look(project).place.radius).toBe(radius);
  });
});

describe("a closer look beside a picture", () => {
  it("has the half that the video has", () => {
    const half = { width: 1080, height: 960, half: true };
    for (const frameMode of ["fill", "card"] as const) {
      const project = film({ frameMode, cropX: 60 });
      const [before, now] = [project, closer(project)].map((of) =>
        look(of, 5, half),
      );
      for (const { place } of [before, now])
        expect(place).toEqual({ x: 0, y: 0, width: 1080, height: 960 });
      expect(before.sw / now.sw).toBeCloseTo(1.35, 2);
      expect(now.x).toBeCloseTo(before.x, 0);
    }
  });
});

describe("heads in a closer look", () => {
  const height = (project: Project) => look(closer(project)).focus.y;
  const tall: [number, number] = [1080, 1920];

  it("are not cut off where nobody has aimed the view", () => {
    // Their middle is above the middle of the picture.
    expect(height(film())).toBeLessThan(HEAD_HEIGHT + 1);
    // The same goes for a card of any size, which is in whole pixels.
    const card = closer(film({ frameMode: "card" }));
    for (const width of [66, 90, 243, 360, 720, 1080]) {
      const room = { width, height: Math.round((width * 16) / 9) };
      expect(look(card, 5, room).focus.y, `${width}`).toBeLessThan(
        HEAD_HEIGHT + 1,
      );
    }
    const fitted = { frameMode: "fit", aspect: "16:9" } as const;
    expect(look(closer(film(fitted, tall))).y).toBeLessThan(860);
  });

  it("leave a view alone that somebody has aimed, or that is of no head", () => {
    expect(height(film({ cropY: 60, cropZoom: 120 }))).toBeGreaterThan(50);
    // They have aimed it in a shape in which it could go up and down.
    expect(height(film({ cropY: 70 }))).toBe(70);
    // What is on a wide screen can be anywhere.
    expect(look(closer(film({ frameMode: "fit" }))).y).toBeCloseTo(540, 0);
    const poster = film({ audioOnly: true, frameMode: "fit" }, tall);
    expect(look(closer({ ...poster, aspect: "1:1" })).y).toBeCloseTo(960, 0);
    const audio = { audioOnly: true, ...PLAIN_ARTWORK };
    for (const frameMode of ["fill", "fit", "card"] as const) {
      const project = film({ ...audio, frameMode, aspect: "1:1" });
      expect(look(closer(project)).y).toBeCloseTo(project.height / 2, 0);
    }
  });
});
