import { describe, expect, it } from "vitest";
import type { ClipRange } from "../src/lib/cuts";
import { pictureSpan } from "../src/lib/pictures";
import { frameSize } from "../src/lib/reframe";
import {
  drawingAt,
  GLIDE_SECONDS,
  type Drawing,
} from "../src/lib/scene-motion";
import { createProject, type Project, type Scene } from "../src/lib/types";
import { recorded, SHAPES } from "./helpers/two-pictures";

const SCREEN = 0;
const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Two people", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  splitX: 15,
  splitX2: 85,
  splitZoom: 130,
  ...changes,
});
const range: ClipRange = { start: 0, end: 60 };
const draw = (
  project: Project,
  time: number,
  clip = range,
  closer?: Parameters<typeof drawingAt>[5],
) => drawingAt(project, project, time, frameSize(project), clip, closer);

/** Everything one can see a split screen like, and where the frame is full. */
const SCENES: Record<string, Omit<Scene, "time">> = {
  both: {},
  first: { only: 0 },
  second: { only: 1 },
  "all of the first": { only: 0, zoom: 10 },
  "all of the second": { only: 1, zoom: 10 },
  "close to the second": { only: 1, zoom: 220 },
  "both, close to the first": { closer: 0, zoom: 240 },
  "both, close to the second": { closer: 1, zoom: 170 },
};
const PROJECTS: Record<string, (changes?: Partial<Project>) => Project> = {
  "a recording": recorded,
  "two halves": talk,
  "a view in a corner": (changes) =>
    talk({ splitShape: "frame", splitShape2: 0, ...changes }),
};
const AT = 20;
const switched = (
  project: Project,
  from: keyof typeof SCENES,
  to: keyof typeof SCENES,
): Project => ({
  ...project,
  splitScenes: [
    { time: 10, ...SCENES[from] },
    { time: AT, ...SCENES[to] },
  ],
});
const ways = Object.keys(SCENES).flatMap((from) =>
  Object.keys(SCENES).flatMap((to) => (from === to ? [] : [{ from, to }])),
);
const cases = Object.entries(PROJECTS).flatMap(([name, make]) =>
  SHAPES.map((aspect) => ({ name, aspect, project: make({ aspect }) })),
);
/** What can be seen: nothing that is as good as gone. */
const visible = ({ views }: Drawing) =>
  views.filter(
    ({ place, opacity }) =>
      opacity > 0.01 && place.width > 3 && place.height > 3,
  );

const near = (a: number, b: number) => Math.abs(a - b) < 0.1;

describe("the way from one scene to the next", () => {
  it.each(cases)(
    "begins and ends with what is there: $name in $aspect",
    ({ project }) => {
      for (const { from, to } of ways) {
        const way = `from ${from} to ${to}`;
        const glides = switched(project, from, to);
        const bare = [from, to].some((scene) => isBare(project, scene));
        for (const [moving, still] of [
          [AT + 1e-6, AT - 1e-6],
          [AT + GLIDE_SECONDS - 1e-6, AT + GLIDE_SECONDS],
        ]) {
          const now = draw(glides, moving);
          const settled = draw(glides, still);
          expect([now.moving, settled.moving], way).toEqual([true, false]);
          for (const { place, crop } of settled.views) {
            const same = visible(now).find(
              (view) =>
                near(view.place.x, place.x) &&
                near(view.place.y, place.y) &&
                near(view.place.width, place.width) &&
                near(view.place.height, place.height) &&
                near(view.crop.sx, crop.sx) &&
                near(view.crop.sy, crop.sy) &&
                near(view.crop.sw, crop.sw),
            );
            expect(same?.opacity, way).toBeCloseTo(1, 2);
          }
          expect(!!now.behind.length, way).toBe(bare);
        }
      }
    },
  );

  it.each(cases)(
    "shows neither too little nor too much: $name in $aspect",
    ({ project }) => {
      const { width, height } = frameSize(project);
      const spots = Array.from({ length: 100 }, (_, at) => ({
        x: ((at % 10) + 0.5) * (width / 10),
        y: (Math.floor(at / 10) + 0.5) * (height / 10),
      }));
      for (const { from, to } of ways) {
        const glides = switched(project, from, to);
        const bare = [from, to].some((scene) => isBare(project, scene));
        for (let step = 0; step < 20; step++) {
          const way = `from ${from} to ${to}, step ${step}`;
          const time = AT + ((step + 0.5) / 20) * GLIDE_SECONDS;
          const { views, behind } = draw(glides, time);
          for (const { place, crop } of views) {
            const { sx, sy, sw, sh } = crop;
            // Nothing is stretched, or shows what is not in its picture.
            expect(sw / sh / (place.width / place.height), way).toBeCloseTo(
              1,
              1,
            );
            const { cameraAt = 1 } = project;
            const inCamera = sx + sw / 2 > project.width * cameraAt;
            const span = pictureSpan(
              project,
              project.width,
              inCamera ? 75 : 25,
            );
            expect(sx, way).toBeGreaterThan(span.left - 0.01);
            expect(sx + sw, way).toBeLessThan(span.left + span.width + 0.01);
            expect(sy, way).toBeGreaterThan(-0.01);
            expect(sy + sh, way).toBeLessThan(project.height + 0.01);
          }
          if (bare) {
            expect(behind[0].opacity, way).toBe(1);
            continue;
          }
          // Nothing shines through where the frame was full, and will be.
          const covered = spots.every(({ x, y }) =>
            views.some(
              ({ place, opacity }) =>
                opacity === 1 &&
                !place.radius &&
                x >= place.x &&
                x <= place.x + place.width &&
                y >= place.y &&
                y <= place.y + place.height,
            ),
          );
          expect(covered, way).toBe(true);
        }
      }
    },
  );

  it("moves a view that stays, and neither jumps nor turns around", () => {
    const glides = switched(recorded(), "both", "second");
    const places = Array.from({ length: 60 }, (_, frame) => {
      const { views } = draw(glides, AT + (frame / 60) * GLIDE_SECONDS);
      const camera = views.find(({ crop }) => crop.sx > 1600)!;
      return [camera.place.y, camera.place.height, camera.crop.sw];
    });
    for (const [index, now] of places.entries()) {
      if (!index) continue;
      const before = places[index - 1];
      // Up, bigger, and closer all the time, in steps too small to see.
      expect(now[0]).toBeLessThanOrEqual(before[0]);
      expect(now[1]).toBeGreaterThanOrEqual(before[1]);
      expect(before[0] - now[0]).toBeLessThan(20);
      expect(Math.abs(now[2] - before[2])).toBeLessThan(20);
    }
  });
});

describe("the way to a closer look where there is one view", () => {
  /** What can be seen there, and whether all of its room is covered. */
  const LOOKS: Record<string, Omit<Scene, "time">> = {
    usual: {},
    closer: { only: 0, zoom: 240, points: [{ time: 0, x: 70, y: 30 }] },
    filled: { only: 0, zoom: 100 },
    whole: { only: 0, zoom: 10 },
  };
  const ways = Object.keys(LOOKS).flatMap((from) =>
    Object.keys(LOOKS).flatMap((to) => (from === to ? [] : [{ from, to }])),
  );
  const cases = (["fill", "fit", "card"] as const).flatMap((frameMode) =>
    SHAPES.map((aspect) => ({ frameMode, aspect })),
  );
  const looking = (settings: Partial<Project>, from: string, to: string) =>
    talk({
      ...{ cropX: 30, cropZoom: 110, ...settings },
      cropScenes: [
        { time: 10, ...LOOKS[from] },
        { time: AT, ...LOOKS[to] },
      ],
    });

  it.each(cases)(
    "is one move from one to the other: $frameMode in $aspect",
    (settings) => {
      for (const { from, to } of ways) {
        const way = `from ${from} to ${to}`;
        const project = looking(settings, from, to);
        const at = (after: number) => draw(project, AT + after).views;
        const [before, then] = [at(-1e-6)[0], at(GLIDE_SECONDS)[0]];
        const steps = Array.from({ length: 11 }, (_, step) => {
          const views = at(Math.min(step / 10, 0.999999) * GLIDE_SECONDS);
          // It is the same view all the time, so nothing fades.
          expect(
            views.map(({ opacity }) => opacity),
            way,
          ).toEqual([1]);
          return views[0];
        });
        for (const [is, should] of [
          [steps[0], before],
          [steps[10], then],
        ]) {
          expect(near(is.place.width, should.place.width), way).toBe(true);
          expect(near(is.place.y, should.place.y), way).toBe(true);
          expect(near(is.crop.sx, should.crop.sx), way).toBe(true);
          expect(near(is.crop.sw, should.crop.sw), way).toBe(true);
        }
        const scales = steps.map(({ place, crop }) => place.width / crop.sw);
        const grows = scales[10] >= scales[0];
        for (const [index, { place, crop }] of steps.entries()) {
          const { sx, sy, sw, sh } = crop;
          expect(sw / sh / (place.width / place.height), way).toBeCloseTo(1, 1);
          expect(sx, way).toBeGreaterThan(-0.01);
          expect(sy, way).toBeGreaterThan(-0.01);
          expect(sx + sw, way).toBeLessThan(1920.01);
          expect(sy + sh, way).toBeLessThan(1080.01);
          if (settings.frameMode === "card")
            expect(place, way).toEqual(before.place);
          if (!index) continue;
          // Closer all the time, or farther away.
          const by = scales[index] - scales[index - 1];
          expect(grows ? by : -by, way).toBeGreaterThan(-1e-3);
        }
      }
    },
  );

  it("is over at once if nobody wants it to move", () => {
    const project = looking({ frameMode: "fill" }, "usual", "closer");
    expect(draw(project, AT + 0.1).moving).toBe(true);
    const cut = draw({ ...project, splitChange: "cut" }, AT + 0.1);
    expect(cut.moving).toBe(false);
    expect(cut.views).toEqual(draw(project, AT + 1).views);
  });

  it("is over at once where another video begins", () => {
    const project = looking({ frameMode: "fill" }, "usual", "closer");
    const other = (start: number): Project => ({
      ...project,
      parts: [
        { name: "one.mp4", start: 0 },
        { name: "two.mp4", start },
      ],
    });
    const settled = draw(project, AT + 1).views;
    // Whether the change comes with it, or up to a moment later.
    for (const start of [AT, AT - 0.04]) {
      const now = draw(other(start), AT + 0.1);
      expect(now.moving).toBe(false);
      expect(now.views).toEqual(settled);
    }
    for (const start of [AT - 1, AT + 0.2])
      expect(draw(other(start), AT + 0.1).moving).toBe(true);
    // The new video is not on its way to anything that the old one showed.
    expect(draw(other(AT + 0.2), AT + 0.19).moving).toBe(true);
    expect(draw(other(AT + 0.2), AT + 0.2).moving).toBe(false);
  });

  it("has something behind it while the frame is not full", () => {
    const behind = (from: string, to: string, frameMode: "fill" | "fit") =>
      draw(looking({ frameMode }, from, to), AT + 0.25).behind;
    expect(behind("usual", "closer", "fill")).toEqual([]);
    const [soft] = behind("usual", "whole", "fill");
    expect(soft).toMatchObject({ opacity: 1 });
    // It is the middle of the picture, and does not move with the view.
    const { sx, sw } = soft.crop;
    expect(sx + sw / 2).toBeCloseTo(960, 0);
    expect(behind("whole", "usual", "fill")).toEqual([soft]);
    expect(behind("usual", "closer", "fit")).toEqual([soft]);
  });
});

/** Whether a scene leaves something of the frame empty. */
function isBare(project: Project, scene: string) {
  const { views, behind } = draw(
    { ...project, splitScenes: [{ time: 0, ...SCENES[scene] }] },
    AT,
  );
  const { width, height } = frameSize(project);
  const [{ place }] = views;
  const bare =
    views.length === 1 &&
    (place.width < width - 0.5 || place.height < height - 0.5);
  expect(!!behind.length).toBe(bare);
  return bare;
}

describe("what lies on what", () => {
  it("uncovers the view behind the one that gets smaller", () => {
    const glides = switched(recorded(), "second", "both");
    const { views } = draw(glides, AT + 0.1);
    expect(views.map(({ crop }) => crop.sx > 1600)).toEqual([false, true]);
    expect(views.map(({ opacity }) => opacity)).toEqual([1, 1]);
    // The screen waits where it will be.
    expect(views[0].place).toEqual(draw(glides, AT + 1).views[0].place);
  });

  it("lets a small view come out of its corner, on top of the other", () => {
    const project = PROJECTS["a view in a corner"]({ aspect: "16:9" });
    const glides = switched(project, "first", "both");
    const sizes = [0.05, 0.25, 0.45].map((after) => {
      const { views } = draw(glides, AT + after);
      expect(views).toHaveLength(2);
      const [, { place, opacity }] = views;
      expect(opacity).toBe(1);
      expect(place.radius).toBeGreaterThan(0);
      return [place.width, place.x + place.width / 2];
    });
    const [small, half, big] = sizes.map(([width]) => width);
    expect(small).toBeLessThan(half);
    expect(half).toBeLessThan(big);
    const middles = sizes.map(([, middle]) => middle);
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(0.001);
  });

  it("lets that view grow until it fills the frame", () => {
    const project = PROJECTS["a view in a corner"]({ aspect: "16:9" });
    const { views } = draw(switched(project, "both", "second"), AT + 0.25);
    const [behind, front] = views;
    expect(behind.place).toMatchObject({ x: 0, y: 0 });
    const settled = draw(project, AT).views[1].place;
    expect(front.place.width).toBeGreaterThan(settled.width);
    expect(front.place.radius).toBeLessThan(settled.radius!);
  });

  it("lets it go back into its corner", () => {
    const project = PROJECTS["a view in a corner"]({ aspect: "16:9" });
    const glides = switched(project, "both", "first");
    const settled = draw(project, AT).views[1].place;
    const [, { place, opacity }] = draw(glides, AT + 0.25).views;
    expect(opacity).toBe(1);
    expect(place.width).toBeCloseTo(settled.width / 2);
    expect(place.radius).toBeCloseTo(settled.radius! / 2);
  });

  it("keeps the small view on top, whichever it is", () => {
    const corner = { splitShape: 0, splitShape2: "frame" } as const;
    const { views } = draw(talk({ ...corner, aspect: "16:9" }), AT);
    expect(views.map(({ place }) => !!place.radius)).toEqual([false, true]);
    expect(views[1].crop.sx).toBeLessThan(views[0].crop.sx + 960);
  });

  it("comes closer to one point, which stays where it is", () => {
    const looks = (x: number, zoom: number, time: number): Scene => ({
      ...{ time, only: 0, zoom },
      points: [{ time, x, y: 40 }],
    });
    const project = talk({
      splitScenes: [looks(20, 100, 10), looks(70, 250, AT)],
    });
    const crops = [-1, 0.1, 0.25, 0.4, 1].map(
      (after) => draw(project, AT + after).views[0].crop,
    );
    const [from, to] = [crops[0], crops[4]];
    const point = (from.sx * to.sw - to.sx * from.sw) / (to.sw - from.sw);
    const places = crops.map(({ sx, sw }) => (point - sx) / sw);
    for (const place of places) expect(place).toBeCloseTo(places[0]);
  });

  it("comes closer to somebody who already was there alone", () => {
    const project = talk({
      splitKeyframes: [{ time: 0, parts: [{ x: 30, y: 50 }] }],
      splitScenes: [{ time: AT, only: 1, zoom: 200 }, { time: AT + 5 }],
    });
    for (const time of [AT, AT + 5]) {
      const { views } = draw(project, time + 0.25);
      expect(views).toHaveLength(1);
      expect(views[0].opacity).toBe(1);
      expect(views[0].crop.sh).toBeGreaterThan(560);
      expect(views[0].crop.sh).toBeLessThan(810);
    }
  });

  it("fades from one view to the other if none stays", () => {
    const [first, half] = [0.1, 0.25].map((after) =>
      draw(switched(talk(), "first", "second"), AT + after),
    );
    expect(first.views.map(({ opacity }) => opacity)).toEqual([
      1,
      expect.closeTo(0.032, 2),
    ]);
    expect(half.views[1].opacity).toBeCloseTo(0.5);
  });

  it("fades from one blurred background to the other", () => {
    const { behind } = draw(
      switched(talk(), "all of the first", "all of the second"),
      AT + 0.25,
    );
    expect(behind.map(({ opacity }) => opacity)).toEqual([1, 0.5]);
    expect(behind[0].crop.sx).toBeLessThan(behind[1].crop.sx);
    const same = draw(
      {
        ...talk(),
        splitScenes: [
          { time: 10, only: 0, zoom: 10 },
          { time: AT, only: 0, zoom: 20 },
        ],
      },
      AT + 0.25,
    );
    expect(same.behind).toHaveLength(1);
  });
});

describe("views that are at their new places at once", () => {
  const project = switched(recorded(), "both", "second");
  const isMoving = (changes: Partial<Project>, clip: ClipRange, after = 0.1) =>
    draw({ ...project, ...changes }, AT + after, clip).moving;

  it("do not glide if nobody wants them to", () => {
    expect(isMoving({}, range)).toBe(true);
    expect(isMoving({ splitChange: "glide" }, range)).toBe(true);
    expect(isMoving({ splitChange: "cut" }, range)).toBe(false);
  });

  it("are there when the clip begins", () => {
    expect(isMoving({}, { start: AT, end: 60 })).toBe(false);
    expect(isMoving({}, { start: AT + 0.05, end: 60 })).toBe(false);
    expect(isMoving({}, { start: AT - 1, end: 60 })).toBe(true);
  });

  it("are there after a jump to another moment", () => {
    const cut = (start: number, end: number): ClipRange => ({
      ...range,
      cuts: [{ start, end, kind: "manual" }],
    });
    // The change itself was cut out, or comes with the jump.
    expect(isMoving({}, cut(AT - 2, AT + 0.05))).toBe(false);
    expect(isMoving({}, cut(AT - 2, AT))).toBe(false);
    expect(isMoving({}, cut(AT - 2, AT - 0.03))).toBe(false);
    // They were on their way when it came.
    expect(isMoving({}, cut(AT + 0.1, AT + 0.3), 0.35)).toBe(false);
    // Jumps before and after that do not matter.
    expect(isMoving({}, cut(AT - 2, AT - 1))).toBe(true);
    expect(isMoving({}, cut(AT + 0.2, AT + 0.3))).toBe(true);
  });

  it("take as long at any speed", () => {
    const still = (speed: number, after: number) =>
      !isMoving({}, { ...range, speed }, after);
    expect([still(2, 0.9), still(2, 1.01)]).toEqual([false, true]);
    expect([still(0.5, 0.24), still(0.5, 0.26)]).toEqual([false, true]);
  });

  it("begin with both if nothing was chosen before", () => {
    const first = recorded({ splitScenes: [{ time: AT, only: SCREEN }] });
    expect(draw(first, AT + 0.1).views).toHaveLength(2);
    expect(draw(first, AT + 0.6).views).toHaveLength(1);
  });
});

it("gets closer with the clip, but never cuts a whole picture off", () => {
  const closer = { motion: 1.2, whole: 1.1 };
  const width = (scene: string) => {
    const project = {
      ...talk(),
      splitScenes: [{ time: 0, ...SCENES[scene] }],
    };
    const [usual, zoomed] = [undefined, closer].map(
      (by) => draw(project, 5, range, by).views[0].crop.sw,
    );
    return usual / zoomed;
  };
  expect(width("first")).toBeCloseTo(1.2);
  expect(width("both")).toBeCloseTo(1.2);
  // Only when one moment changes to the next, for a very short time.
  expect(width("all of the first")).toBeCloseTo(1.1);
});
