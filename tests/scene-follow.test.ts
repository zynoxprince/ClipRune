import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import {
  followAgain,
  followFaces,
  framedAlike,
  framingFor,
  nothingToFollow,
} from "../src/lib/follow-faces";
import { cropRect } from "../src/lib/pictures";
import { movePicture, stopFollowing } from "../src/lib/reframe";
import { showFrom } from "../src/lib/scenes";
import { splitPlaces } from "../src/lib/split-view";
import { viewsAt } from "../src/lib/views";
import {
  ASPECTS,
  createProject,
  type Aspect,
  type Clip,
  type Project,
  type Scene,
} from "../src/lib/types";
import { looksAt, type Seen } from "./helpers/people";
import { recorded, SHAPES } from "./helpers/two-pictures";

const [SCREEN, CAMERA] = [0, 1] as const;
const clip: Clip = { id: "a", title: "A", start: 0, end: 30 };
const withScenes = (
  project: Project,
  splitScenes: Scene[],
  changes: Partial<Clip> = {},
): Project => ({
  ...project,
  clips: [{ ...clip, ...changes, appearance: { splitScenes } }],
});
const peopleWho = (who: (time: number) => readonly Seen[]) => ({
  knows: () => true,
  sights: (ranges: readonly { start: number; end: number }[]) =>
    ranges.map(({ start, end }) => {
      expect(end).toBeGreaterThan(start);
      return { start, end, looks: looksAt(start, end, who), cuts: [] };
    }),
});
const own = (project: Project) => projectForClip(project, project.clips[0]);
const scenesOf = (project: Project) => own(project).splitScenes!;
/** What is seen at some time in one view, or in the only one. */
function seen(project: Project, time: number, view = 0) {
  const settings = own(project);
  const height = 1000;
  const width = ASPECTS[settings.aspect] * height;
  const views = viewsAt(settings, time, { width, height });
  const { place, focus, zoom, pictures } = views[view];
  const { sx, sy, sw, sh } = cropRect(pictures, settings, place, focus, zoom);
  return { left: sx, right: sx + sw, top: sy, bottom: sy + sh };
}

describe("the camera of a recording, while only that is seen", () => {
  /** Walks through the picture of the camera, which begins at 1600. */
  const at = (time: number) => (time < 8 ? 1_850 : time < 16 ? 2_250 : 2_000);
  const people = peopleWho((time) => [{ x: at(time), y: 380, size: 130 }]);
  const scenes: Scene[] = [
    { time: 4, only: CAMERA },
    { time: 12, only: SCREEN },
    { time: 14, only: CAMERA, zoom: 180 },
    { time: 20 },
  ];

  it.each<Aspect>(SHAPES)("follows along in %s", (aspect) => {
    const project = withScenes(recorded({ aspect }), scenes);
    const { project: next, followed } = followFaces(
      project,
      project.clips,
      people,
    );
    expect(followed).toBe(1);
    expect(next.splitScenes).toBeUndefined();
    for (const time of [4, 6, 9.5, 11.9, 14, 15, 18, 19.9]) {
      const { left, right, top, bottom } = seen(next, time);
      const x = at(time);
      expect(x - 65).toBeGreaterThan(left);
      expect(x + 65).toBeLessThan(right);
      expect(315).toBeGreaterThan(top);
      expect(445).toBeLessThan(bottom);
    }
    const [first, screen, second, both] = scenesOf(next);
    // A square camera leaves nothing out in a square frame.
    if (aspect === "1:1") expect(first).toEqual(scenes[0]);
    else expect(first.follows).toBe(true);
    expect(second.follows).toBe(true);
    expect(second).toMatchObject({ time: 14, only: CAMERA, zoom: 180 });
    expect([screen, both]).toEqual([scenes[1], scenes[3]]);
    // Nothing is planned for what this scene does not show.
    expect(second.points![0].time).toBeGreaterThanOrEqual(14);
    expect(second.points!.at(-1)!.time).toBeLessThanOrEqual(20);
  });

  it("stands still where all of it is seen", () => {
    const whole: Scene[] = [{ time: 4, only: CAMERA, zoom: 10 }];
    const project = withScenes(recorded(), whole);
    const { splitScenes } = framingFor(
      project,
      project.clips[0],
      people,
    )!.changes;
    expect(splitScenes).toEqual(whole);
    // It also does after it has followed somebody from closer by.
    const points = [{ time: 4, x: 60, y: 50 }];
    const before = withScenes(recorded(), [
      { ...whole[0], points, follows: true },
    ]);
    expect(
      framingFor(before, before.clips[0], people)!.changes.splitScenes,
    ).toEqual(whole);
    // From here it is cut off left and right, with nothing above and below.
    const closer = withScenes(recorded({ aspect: "9:16" }), [
      { time: 4, only: CAMERA, zoom: 80 },
    ]);
    const next = followFaces(closer, closer.clips, people).project;
    expect(scenesOf(next)[0].points!.length).toBeGreaterThan(1);
    expect(seen(next, 12).right).toBeGreaterThan(2_315);
  });

  it("does not look for them on the screen", () => {
    const close: Scene[] = [{ time: 4, only: SCREEN, zoom: 200 }];
    const project = withScenes(recorded(), close);
    const next = followFaces(project, project.clips, people).project;
    expect(scenesOf(next)).toEqual(close);
  });

  it("does not take away what somebody has aimed", () => {
    const aimed: Scene = {
      time: 4,
      only: CAMERA,
      points: [{ time: 4, x: 90, y: 50 }],
    };
    const project = withScenes(recorded(), [aimed, { time: 12, only: CAMERA }]);
    const [first, second] = scenesOf(
      followFaces(project, project.clips, people).project,
    );
    expect(first).toEqual(aimed);
    expect(second.follows).toBe(true);
  });

  it("does not change again what already follows", () => {
    const project = withScenes(recorded(), scenes);
    const next = followFaces(project, project.clips, people).project;
    expect(followFaces(next, next.clips, people).project).toBe(next);
  });

  it("only is planned for the part that a clip shows", () => {
    const project = withScenes(recorded(), scenes, { start: 15, end: 30 });
    const next = followFaces(project, project.clips, people).project;
    const [first, screen, second] = scenesOf(next);
    expect([first, screen]).toEqual([scenes[0], scenes[1]]);
    expect(second.points![0].time).toBeGreaterThanOrEqual(15);
    const cut = withScenes(recorded(), scenes, {
      cuts: [{ start: 3, end: 13, kind: "manual" }],
    });
    expect(scenesOf(followFaces(cut, cut.clips, people).project)[0]).toEqual(
      scenes[0],
    );
  });
});

describe("a scene that is chosen while both views follow somebody", () => {
  const people = peopleWho((time) => [
    { x: time < 10 ? 1_850 : 2_250, y: 380, size: 130 },
  ]);
  const project: Project = { ...recorded(), clips: [clip] };
  const following = followFaces(project, project.clips, people).project;
  const choose = (from: Project, time: number, only?: 0 | 1) =>
    applyAppearance(
      from,
      { splitScenes: showFrom(own(from).splitScenes, time, only, clip) },
      clip.id,
    );

  it("follows them as well, right away", () => {
    const chosen = choose(following, 5, CAMERA);
    const next = followAgain(following, chosen, people);
    expect(scenesOf(next)[0]).toMatchObject({ time: 5, follows: true });
    expect(seen(next, 20).right).toBeGreaterThan(2_315);
    // Later it ends, so there is less to follow.
    const ended = followAgain(next, choose(next, 9, SCREEN), people);
    expect(scenesOf(ended)[0].points!.at(-1)!.time).toBeLessThanOrEqual(9);
    expect(scenesOf(ended)[1]).toEqual({ time: 9, only: SCREEN });
  });

  it("does not if nobody was followed before", () => {
    const chosen = choose(project, 5, CAMERA);
    expect(followAgain(project, chosen, people)).toBe(chosen);
  });

  it("stays where somebody drags it", () => {
    const chosen = followAgain(following, choose(following, 5, CAMERA), people);
    const dragged = applyAppearance(
      chosen,
      movePicture(own(chosen), { time: 6 }, { x: 0.1, y: 0 }),
      clip.id,
    );
    expect(followAgain(chosen, dragged, people)).toBe(dragged);
    expect(scenesOf(dragged)[0].follows).toBeFalsy();
  });
});

describe("a closer look at somebody next to another view", () => {
  const at = (time: number) => (time < 12 ? 1_850 : 2_250);
  const people = peopleWho((time) => [{ x: at(time), y: 380, size: 130 }]);

  it.each<Aspect>(SHAPES)("keeps to them as well in %s", (aspect) => {
    const scenes: Scene[] = [
      { time: 4, closer: SCREEN, zoom: 200 },
      { time: 8, closer: CAMERA, zoom: 200 },
      { time: 20 },
    ];
    const project = withScenes(recorded({ aspect }), scenes);
    const next = followFaces(project, project.clips, people).project;
    const [screen, camera, both] = scenesOf(next);
    expect([screen, both]).toEqual([scenes[0], scenes[2]]);
    expect(camera).toMatchObject({ ...scenes[1], follows: true });
    for (const time of [8, 11, 13.5, 19.9]) {
      const { left, right, top, bottom } = seen(next, time, CAMERA);
      expect(right - left).toBeLessThan(900 / 1.99);
      expect(at(time) - 65).toBeGreaterThan(left);
      expect(at(time) + 65).toBeLessThan(right);
      expect(315).toBeGreaterThan(top);
      expect(445).toBeLessThan(bottom);
    }
    // It is planned again when somebody zooms, and stays where they drag it.
    const zoomed = withScenes(next, [screen, { ...camera, zoom: 150 }, both]);
    const again = scenesOf(followAgain(next, zoomed, people))[1];
    expect(again).toMatchObject({ closer: CAMERA, zoom: 150, follows: true });
    expect(again.points).not.toEqual(camera.points);
    const dragged = applyAppearance(
      next,
      movePicture(own(next), { time: 9, panel: CAMERA }, { x: 0.05, y: 0 }),
      clip.id,
    );
    expect(scenesOf(dragged)[1].follows).toBeFalsy();
    expect(scenesOf(followAgain(next, dragged, people))[1]).toEqual(
      scenesOf(dragged)[1],
    );
    // Without anybody to follow, it looks at what is in the middle then.
    const { splitScenes } = stopFollowing(own(next), 9);
    expect(splitScenes).toEqual(scenes);
  });

  it("waits for them while the other one has all of the frame", () => {
    const [left, right] = [450, 1_450];
    const two = peopleWho((time) => [
      { x: left, y: 420, talks: time < 8 },
      ...(time < 10 ? [] : [{ x: right, y: 420, talks: true }]),
    ]);
    const project = withScenes(
      {
        ...createProject("Interview", 60, "talk.mp4", 1920, 1080),
        frameMode: "split",
      },
      [{ time: 2, closer: 1, zoom: 250 }],
    );
    const next = followFaces(project, project.clips, two).project;
    const settings = own(next);
    expect(splitPlaces(settings, 5, 720, 1280)).toHaveLength(1);
    expect(splitPlaces(settings, 20, 720, 1280)).toHaveLength(2);
    expect(settings.splitScenes![0].follows).toBe(true);
    for (const [time, view, x] of [
      [5, 0, left],
      [20, 0, left],
      [20, 1, right],
    ]) {
      const { left, right } = seen(next, time, view);
      expect(x - 60).toBeGreaterThan(left);
      expect(x + 60).toBeLessThan(right);
    }
  });
});

describe("closer looks where there is one view", () => {
  const at = (time: number) => (time < 12 ? 500 : 1_400);
  const people = peopleWho((time) => [{ x: at(time), y: 420, size: 130 }]);
  const looking = (
    cropScenes: Scene[],
    changes: Partial<Project> = {},
  ): Project => ({
    ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
    ...changes,
    clips: [{ ...clip, appearance: { cropScenes } }],
  });
  const looksOf = (project: Project) => own(project).cropScenes!;
  const scenes: Scene[] = [
    { time: 8, only: 0, zoom: 220 },
    { time: 16, only: 0, zoom: 10 },
    { time: 20 },
    { time: 24, only: 0, zoom: 180, points: [{ time: 24, x: 5, y: 90 }] },
  ];
  const cases = (["fill", "card"] as const).flatMap((frameMode) =>
    SHAPES.map((aspect) => ({ frameMode, aspect })),
  );

  it.each(cases)(
    "keep to people as well: $frameMode in $aspect",
    (settings) => {
      // A card of another shape than the video leaves something out.
      const project = looking(scenes, { ...settings, cardShape: "1:1" });
      const next = followFaces(project, project.clips, people).project;
      const [closer, whole, usual, aimed] = looksOf(next);
      expect(closer).toMatchObject({ ...scenes[0], follows: true });
      // Neither of these can follow anybody, or has to.
      expect(usual).toEqual(scenes[2]);
      expect(aimed).toEqual(scenes[3]);
      if (settings.frameMode === "fill") expect(whole).toEqual(scenes[1]);
      for (const time of [8, 11, 13.5, 15.9]) {
        const { left, right, top, bottom } = seen(next, time);
        expect(at(time) - 65).toBeGreaterThan(left);
        expect(at(time) + 65).toBeLessThan(right);
        expect(355).toBeGreaterThan(top);
        expect(485).toBeLessThan(bottom);
      }
      // Nothing is planned for what this scene does not show.
      expect(closer.points![0].time).toBeGreaterThanOrEqual(8);
      expect(closer.points!.at(-1)!.time).toBeLessThanOrEqual(16);
      // It is planned already, so there is nothing to do for others.
      expect(followFaces(next, next.clips, people).project).toBe(next);
    },
  );

  it("are planned again when they get closer, and stay where they are dragged", () => {
    const project = looking(scenes.slice(0, 1));
    const next = followFaces(project, project.clips, people).project;
    const [before] = looksOf(next);
    const zoomed = applyAppearance(
      next,
      { cropScenes: [{ ...before, zoom: 300 }] },
      clip.id,
    );
    const [again] = looksOf(followAgain(next, zoomed, people));
    expect(again).toMatchObject({ zoom: 300, follows: true });
    expect(again.points).not.toEqual(before.points);
    const dragged = applyAppearance(
      next,
      movePicture(own(next), { time: 9 }, { x: 0.05, y: 0 }),
      clip.id,
    );
    expect(looksOf(dragged)[0].follows).toBeFalsy();
    expect(followAgain(next, dragged, people)).toBe(dragged);
  });

  it("can follow somebody in a clip that shows all of the video", () => {
    const wide = { aspect: "16:9" } as const;
    const whole = looking([], wide);
    const plain = own(whole);
    expect(nothingToFollow(plain)).toMatch(/already shows the full source/);
    const project = looking([{ time: 8, only: 0, zoom: 200 }], wide);
    expect(nothingToFollow(own(project))).toBeUndefined();
    const next = followFaces(project, project.clips, people).project;
    expect(looksOf(next)[0].follows).toBe(true);
    const { left, right } = seen(next, 20);
    expect(right - left).toBeCloseTo(960, 0);
    expect(at(20) - 65).toBeGreaterThan(left);
    expect(at(20) + 65).toBeLessThan(right);
    // Farther away than usual, there is nothing to follow either.
    const far = looking([{ time: 8, only: 0, zoom: 50 }], wide);
    expect(nothingToFollow(own(far))).toBeDefined();
    const fitted = looking(scenes, { frameMode: "fit" });
    expect(nothingToFollow(own(fitted))).toMatch(/Choose Fill frame/);
  });

  it("keep to whoever the camera shows, next to a screen", () => {
    const camera = peopleWho(() => [{ x: 1_850, y: 380, size: 130 }]);
    const project: Project = {
      ...recorded({ frameMode: "fill", aspect: "9:16", cropX: 75 }),
      clips: [{ ...clip, appearance: { cropScenes: scenes.slice(0, 1) } }],
    };
    const next = followFaces(project, project.clips, camera).project;
    expect(looksOf(next)[0].follows).toBe(true);
    const { left, right } = seen(next, 10);
    expect(left).toBeGreaterThan(1_600);
    expect(1_850 - 65).toBeGreaterThan(left);
    expect(1_850 + 65).toBeLessThan(right);
  });

  it("are framed alike only if they show the same", () => {
    const project = looking(scenes);
    const alike = (other: Project) =>
      framedAlike(
        { project, clip: project.clips[0] },
        { project: other, clip: other.clips[0] },
      );
    const showing = (cropScenes: Scene[]) =>
      applyAppearance(project, { cropScenes }, clip.id);
    expect(alike(showing([...scenes]))).toBe(true);
    const later = [{ ...scenes[0], time: 9 }, ...scenes.slice(1)];
    expect(alike(showing(later))).toBe(false);
    // What another layout would show does not count.
    const { appearance } = project.clips[0];
    const splitScenes: Scene[] = [{ time: 3, only: 1 }];
    const other = { ...clip, appearance: { ...appearance, splitScenes } };
    expect(alike({ ...project, clips: [other] })).toBe(true);
  });
});

describe("one of two people, while only they are seen", () => {
  const people = peopleWho((time) => [
    { x: time < 10 ? 450 : 600, y: 420, talks: time > 10 },
    { x: 1_450, y: 420, talks: time < 10 },
  ]);
  const project = withScenes(
    {
      ...createProject("Interview", 60, "talk.mp4", 1920, 1080),
      frameMode: "split",
    },
    [
      { time: 4, only: 0 },
      { time: 16, only: 1 },
    ],
  );

  it("stay in the picture, whoever talks", () => {
    const next = followFaces(project, project.clips, people).project;
    const shows = (time: number, x: number) => {
      const { left, right } = seen(next, time);
      return x - 60 > left && x + 60 < right;
    };
    for (const time of [4, 8]) expect(shows(time, 450)).toBe(true);
    for (const time of [12, 15.9]) expect(shows(time, 600)).toBe(true);
    for (const time of [16, 25]) expect(shows(time, 1_450)).toBe(true);
  });

  it("are aimed at from as far away as they are seen", () => {
    const far = withScenes(project, [{ time: 4, only: 1, zoom: 50 }]);
    const next = followFaces(far, far.clips, people).project;
    const { left, right } = seen(next, 20);
    expect(right - left).toBeCloseTo(1_215, -1);
    // The video ends to the right, so they cannot be in the middle.
    expect(right).toBeGreaterThan(1_900);
  });
});

describe("whether two clips are framed alike", () => {
  const project = withScenes(recorded(), [{ time: 4, only: CAMERA }]);
  const alike = (other: Project) =>
    framedAlike(
      { project, clip: project.clips[0] },
      { project: other, clip: other.clips[0] },
    );

  it("has to do with what is seen of them", () => {
    const from = (time: number) =>
      withScenes(project, [{ time, only: CAMERA }]);
    expect(alike(from(4))).toBe(true);
    expect(alike(from(5))).toBe(false);
    expect(alike({ ...project, splitChange: "cut" })).toBe(true);
  });
});
