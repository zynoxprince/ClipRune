import { describe, expect, it, vi } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { captionSpan } from "../src/lib/caption-render";
import {
  cannotDirect,
  directClips,
  directViews,
  planAgain,
  type Seen,
} from "../src/lib/direct-views";
import { cropRect, pictureSpan } from "../src/lib/pictures";
import { isPlanned } from "../src/lib/planned-tracks";
import { frameSize, HALVES, swapViews, zoomPanel } from "../src/lib/reframe";
import { sceneAt } from "../src/lib/scenes";
import { COLUMNS, ROWS } from "../src/lib/screen-changes";
import { splitPlaces } from "../src/lib/split-view";
import {
  createProject,
  type Clip,
  type Cue,
  type Project,
  type Scene,
} from "../src/lib/types";
import {
  looksAt as looksAtPeople,
  type Seen as Somebody,
} from "./helpers/people";
import { always, fields, looksAt, screenWith, typing } from "./helpers/screens";
import { recorded, SHAPES } from "./helpers/two-pictures";

const peopleWho = (
  who: (time: number) => readonly Somebody[],
  known = Infinity,
): Required<Seen>["people"] => ({
  knows: (ranges) => ranges.every(({ end }) => end <= known),
  sights: (ranges) =>
    ranges.map(({ start, end }) => ({
      start,
      end,
      looks: looksAtPeople(start, end, who),
      cuts: [],
    })),
});
/** "both 0", "only 1 from 8.2", … */
const inShort = (scenes: readonly Scene[] | undefined) =>
  scenes?.map(
    ({ time, only, closer }) =>
      `${only !== undefined ? `only ${only}` : closer !== undefined ? `closer ${closer}` : "both"} from ${time}`,
  );
const scenesOf = (project: Project, clip = project.clips[0]) =>
  projectForClip(project, clip).splitScenes ?? [];
/** Whether people can see a field of the screen at some moment. */
function placeOf(field: number, project: Project, time: number) {
  const styled = projectForClip(project, project.clips[0]);
  const { width, height } = frameSize(styled);
  const scene = sceneAt(styled.splitScenes, time);
  const [screen, camera] = splitPlaces(styled, time, width, height, scene);
  const { place, focus, zoom } = screen;
  const { sx, sy, sw, sh } = cropRect(styled, styled, place, focus, zoom);
  const span = pictureSpan(styled, styled.width, 25);
  const x = (((field % COLUMNS) + 0.5) / COLUMNS) * span.width;
  const y = ((Math.floor(field / COLUMNS) + 0.5) / ROWS) * styled.height;
  const [across, down] = [(x - sx) / sw, (y - sy) / sh];
  const at = {
    x: place.x + across * place.width,
    y: place.y + down * place.height,
  };
  const other = camera?.place;
  return {
    /** From the top of the frame, in percent. */
    height: (at.y / height) * 100,
    isSeen: across > 0 && across < 1 && down > 0 && down < 1,
    isCovered:
      !!other?.radius &&
      at.x > other.x &&
      at.x < other.x + other.width &&
      at.y > other.y &&
      at.y < other.y + other.height,
  };
}
/** Words all the time, so that nobody seems to be silent. */
const wordsFrom = (...stretches: (readonly [number, number])[]) =>
  stretches.flatMap(([from, to]) =>
    Array.from({ length: Math.round((to - from) * 2) }, (_, index) => ({
      text: "word",
      start: from + index / 2,
      end: from + index / 2 + 0.4,
    })),
  );

const said = (from: number, to: number): Cue => ({
  ...{ id: `said-${from}`, start: from, end: to },
  text: "Somebody says something",
});

/** The screen fills a wide frame, with the camera in front of a corner. */
const CORNER = {
  aspect: "16:9",
  splitShape: "frame",
  splitCorner: "bottom-right",
} satisfies Partial<Project>;
/** Nothing happens. */
const CALM = looksAt(60);
/** Somebody writes something after 20 seconds, for eight seconds. */
const line = looksAt(60, typing(20, 28, { column: 8, row: 14 }));
const screen = screenWith(line);
/** The camera's picture begins after 1,600 pixels. */
const people = peopleWho(() => [{ x: 2_100, y: 380, size: 260 }]);
const tutorial = recorded({ words: wordsFrom([0, 60]) });
const clip = tutorial.clips[0];

const talk: Project = {
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  frameMode: "split",
  clips: [
    { id: "one", title: "One", start: 0, end: 30 },
    { id: "two", title: "Two", start: 30, end: 60 },
  ],
};
const alone: Project = { ...talk, frameMode: "fill" };
/** Two people who take turns every ten seconds. */
const both = peopleWho((time) => [
  { x: 480, y: 420, talks: Math.floor(time / 10) % 2 === 0 },
  { x: 1_440, y: 420, talks: Math.floor(time / 10) % 2 === 1 },
]);

describe("whether views can be switched for somebody", () => {
  it.each<[string, Parameters<typeof cannotDirect>, RegExp | undefined]>([
    ["in a recording", [tutorial, clip, true], undefined],
    ["in a talk", [talk, talk.clips[0], true], undefined],
    ["in any other layout", [alone, alone.clips[0], true], undefined],
    ["in the sample", [{ ...talk, demo: true }, talk.clips[0], true], /sample/],
    [
      "without a picture",
      [{ ...alone, audioOnly: true }, talk.clips[0], true],
      /recording without a video/,
    ],
    [
      "without a clip",
      [talk, undefined, true],
      /Select a clip first, then its views can be switched/,
    ],
    [
      "without a clip to zoom into",
      [alone, undefined, true],
      /Select a clip first, then it can zoom in by itself/,
    ],
    [
      "without the video",
      [talk, talk.clips[0], false],
      /Reattach the source video first. Views are switched by what/,
    ],
    [
      "without the video to look into",
      [alone, talk.clips[0], false],
      /Reattach the source video first. Closer looks are chosen by what/,
    ],
    [
      "with the camera twice",
      [{ ...tutorial, splitX: 75 }, clip, true],
      /Both views show the same picture/,
    ],
    [
      "with the screen twice",
      [{ ...tutorial, splitX2: 25 }, clip, true],
      /Both views show the same picture/,
    ],
    [
      "with both pictures side by side",
      [{ ...tutorial, frameMode: "fit" }, clip, true],
      /side by side/,
    ],
    [
      "with only the screen",
      [{ ...tutorial, frameMode: "fill", cropX: 25 }, clip, true],
      undefined,
    ],
    [
      "with only the camera",
      [{ ...tutorial, frameMode: "card", cropX: 75 }, clip, true],
      /Only the camera is seen here/,
    ],
  ])("%s", (_, given, reason) => {
    const said = cannotDirect(...given);
    if (reason) expect(said).toMatch(reason);
    else expect(said).toBeUndefined();
  });

  it("goes by the clip's own look", () => {
    const own: Clip = { ...clip, appearance: { frameMode: "fit" } };
    expect(cannotDirect(tutorial, own, true)).toMatch(/side by side/);
  });
});

describe("a recording of a screen and a camera", () => {
  const planned = directClips(tutorial, [clip], { people, screen });

  it("shows who talks, and what somebody does", () => {
    expect(planned.switched).toBe(1);
    const scenes = scenesOf(planned.project);
    expect(isPlanned(scenes)).toBe(true);
    const kinds = scenes.map(({ only, closer }) =>
      only !== undefined ? `only ${only}` : `closer ${closer}`,
    );
    // Before and after, both are seen again from time to time.
    const at = kinds.indexOf("closer 0");
    expect(at).toBeGreaterThan(0);
    expect(kinds.filter((kind) => kind === "closer 0")).toHaveLength(1);
    expect(kinds).toContain("only 1");
    expect(kinds).not.toContain("only 0");
    expect(scenes[at].time).toBeGreaterThan(18);
    expect(scenes[at].time).toBeLessThan(20);
    expect(scenes[at + 1].time).toBeGreaterThan(29);
    expect(scenes[at + 1].time).toBeLessThan(32);
    // Nothing else has changed.
    expect({ ...planned.project, clips: [] }).toEqual({
      ...tutorial,
      clips: [],
    });
    const { appearance, ...rest } = planned.project.clips[0];
    expect(rest).toEqual(clip);
    expect(Object.keys(appearance!).sort()).toEqual([
      "splitKeyframes",
      "splitScenes",
    ]);
  });

  it("keeps the face in the picture when it is alone", () => {
    const scene = scenesOf(planned.project).find(({ only }) => only === 1)!;
    expect(scene).toMatchObject({ follows: true });
    expect(scene.points!.length).toBeGreaterThan(0);
  });

  it.each(SHAPES)("shows all of what happens in %s", (aspect) => {
    for (const room of [
      {},
      HALVES,
      { splitShape: "frame", splitCorner: "bottom-right" } as const,
    ]) {
      const shaped = { ...tutorial, aspect, ...room };
      const { project } = directClips(shaped, [clip], { people, screen });
      for (const { time, changed } of line)
        for (const field of changed)
          expect({
            time,
            field,
            ...placeOf(field, project, time),
          }).toMatchObject({
            time,
            field,
            isSeen: true,
            isCovered: false,
          });
      const scene = sceneAt(scenesOf(project), 24)!;
      expect(scene.closer ?? scene.only).toBe(0);
    }
  });

  it("leaves the camera out when it is always in front of something", () => {
    const written = fields([42, 46], [23, 25]);
    const behind = screenWith(looksAt(60, always(20, 28, written)));
    const shaped = { ...tutorial, ...CORNER };
    const { project } = directClips(shaped, [clip], { people, screen: behind });
    const scene = sceneAt(scenesOf(project), 24)!;
    expect(scene).toMatchObject({ only: 0 });
    expect(scene.closer).toBeUndefined();
    for (const field of written)
      expect(placeOf(field, project, 24)).toMatchObject({
        isSeen: true,
        isCovered: false,
      });
  });

  it("does not look closer than the video is sharp", () => {
    const closest = (scale: number) => {
      const smaller = recorded({
        words: tutorial.words,
        width: 2500 * scale,
        height: 900 * scale,
      });
      const { project } = directClips(smaller, smaller.clips, { screen });
      const zooms = scenesOf(project).map(({ zoom }) => zoom ?? 100);
      return Math.max(...zooms);
    };
    const sharp = closest(1);
    // The screen is 1600 pixels wide, and at least 560 of them have to be seen.
    expect(sharp).toBeGreaterThan(200);
    expect(closest(0.5)).toBeLessThanOrEqual((100 * 800) / 560 + 0.01);
    expect(closest(0.5)).toBeGreaterThan(130);
    expect(closest(0.3)).toBe(100);
  });

  it("goes on when nobody can look for faces", () => {
    const { project, switched } = directClips(tutorial, [clip], { screen });
    expect(switched).toBe(1);
    const scenes = scenesOf(project);
    expect(scenes.some(({ only }) => only === 1)).toBe(true);
    expect(scenes.some(({ closer }) => closer === 0)).toBe(true);
    expect(scenes.some(({ follows }) => follows)).toBe(false);
  });

  it("does not show an empty chair, or somebody who is silent", () => {
    // They leave after ten seconds.
    const leaving = peopleWho((time) =>
      time < 10 ? [{ x: 2_100, y: 380, size: 260 }] : [],
    );
    const alone = (scenes: readonly Scene[]) =>
      scenes.flatMap(({ time, only }, index) =>
        only === 1 ? [[time, scenes[index + 1]?.time ?? 60]] : [],
      );
    const left = directClips(tutorial, [clip], { people: leaving, screen });
    const [first, ...others] = alone(scenesOf(left.project));
    expect(first[0]).toBe(0);
    expect(first[1]).toBeLessThanOrEqual(11.6);
    expect(others).toEqual([]);
    // Whoever looks down for a second is still there.
    const nodding = peopleWho((time) =>
      time >= 8 && time < 9.2 ? [] : [{ x: 2_100, y: 380, size: 260 }],
    );
    const seen = directClips(tutorial, [clip], { people: nodding, screen });
    expect(inShort(scenesOf(seen.project))).toEqual(
      inShort(scenesOf(planned.project)),
    );
    const quiet = recorded({ words: wordsFrom([0, 12], [40, 60]) });
    const heard = directClips(quiet, quiet.clips, { people, screen });
    for (const [from, to] of alone(scenesOf(heard.project)))
      expect(to <= 12.5 || from >= 39.5).toBe(true);
    // Without any words, the sound tells it.
    const sound = directClips(
      {
        ...quiet,
        words: undefined,
        waveform: { peaks: [], duration: 60, quiet: [[11.9, 40]] },
      },
      quiet.clips,
      { people, screen },
    );
    expect(inShort(scenesOf(sound.project))).toEqual(
      inShort(scenesOf(heard.project)),
    );
  });

  it("says when it is in the video, whatever a clip leaves out", () => {
    const cut: Clip = {
      ...clip,
      start: 1,
      end: 50,
      speed: 2.1,
      cuts: [{ start: 9.01234, end: 13.04567, kind: "manual" }],
    };
    const changed = { ...tutorial, clips: [cut] };
    const scenes = directViews(changed, cut, { people, screen })!;
    // Every one of them is a whole millisecond.
    for (const { time } of scenes)
      expect(time).toBe(Math.round(time * 1000) / 1000);
    expect(scenes[0].time).toBe(1);
    const closer = scenes.find((scene) => scene.closer === 0)!;
    // At twice the speed, it is there twice as early.
    expect(closer.time).toBeGreaterThan(17);
    expect(closer.time).toBeLessThan(20);
    for (const { time } of scenes) {
      expect(time).toBeLessThan(50);
      expect(time > 9 && time < 13).toBe(false);
      expect(Math.round(time * 1000) / 1000).toBe(time);
    }
  });

  it("knows what has changed in a part that is left out", () => {
    // All of it happens in there, so it is new right afterwards.
    const hidden: Clip = {
      ...clip,
      cuts: [{ start: 16, end: 34, kind: "manual" }],
    };
    const looks = looksAt(60, always(20, 28, fields([4, 43], [3, 25])));
    const project = { ...tutorial, clips: [hidden] };
    const scenes = directViews(project, hidden, {
      people,
      screen: screenWith(looks),
    })!;
    expect(sceneAt(scenes, 14)?.only).toBe(1);
    expect(sceneAt(scenes, 34.1)).not.toHaveProperty("only");
    expect(sceneAt(scenes, 40)?.only).toBe(1);
    // The same is true for a moment that is left out.
    const short: Clip = {
      ...clip,
      cuts: [{ start: 26, end: 27.5, kind: "manual" }],
    };
    const moment = always(26.4, 27, fields([4, 43], [3, 25]));
    const others = directViews({ ...tutorial, clips: [short] }, short, {
      people,
      screen: screenWith(looksAt(60, moment)),
    })!;
    expect(sceneAt(others, 27.6)).not.toHaveProperty("only");
  });

  it("works with the views the other way around", () => {
    const swapped = swapViews(tutorial);
    const { project } = directClips(swapped, swapped.clips, { people, screen });
    const scenes = scenesOf(project);
    expect(new Set(scenes.map(({ only }) => only))).toEqual(
      new Set([0, undefined]),
    );
    expect(scenes.filter(({ closer }) => closer === 1)).toHaveLength(1);
    expect(scenes.some(({ closer }) => closer === 0)).toBe(false);
  });

  it("is the same project if it is like that already", () => {
    const again = directClips(planned.project, planned.project.clips, {
      people,
      screen,
    });
    expect(again.switched).toBe(1);
    expect(again.project).toBe(planned.project);
    // A saved project does not know anymore that it was planned.
    const opened: Project = structuredClone(planned.project);
    expect(isPlanned(scenesOf(opened))).toBe(false);
    const known = directClips(opened, opened.clips, { people, screen });
    expect(known.project).toBe(opened);
    expect(isPlanned(scenesOf(opened))).toBe(true);
  });

  it("leaves a camera alone that somebody has aimed", () => {
    for (const changes of [
      { splitX2: 70 },
      { splitY2: 60 },
      { splitZoom2: 140 },
      // They wanted to aim it by hand, and have not done it yet.
      { splitKeyframes: [] },
    ] satisfies Partial<Project>[]) {
      const aimed = applyAppearance(tutorial, changes);
      const { project, switched } = directClips(aimed, aimed.clips, {
        people,
        screen,
      });
      expect(switched).toBe(1);
      expect(scenesOf(project).some(({ follows }) => follows)).toBe(false);
      const styled = projectForClip(project, project.clips[0]);
      expect(styled).toMatchObject(changes);
      expect(styled.splitKeyframes ?? []).toEqual([]);
    }
  });

  it("makes room for nothing if nothing is left to see", () => {
    // Nobody says anything, and nothing happens.
    const silent = { people: peopleWho(() => []), screen: screenWith(CALM) };
    const empty = directClips(planned.project, planned.project.clips, silent);
    expect(empty.switched).toBe(0);
    expect(scenesOf(empty.project)).toEqual([]);
    expect(isPlanned(scenesOf(empty.project))).toBe(true);
    // What somebody has chosen by hand stays.
    const own = applyAppearance(
      tutorial,
      { splitScenes: [{ time: 3, only: 0 }] },
      clip.id,
    );
    expect(directClips(own, own.clips, silent)).toEqual({
      project: own,
      ...{ switched: 0, zoomed: 0, restless: 0 },
    });
    expect(directClips(tutorial, [clip], silent).project).toBe(tutorial);
  });

  it("takes the place of what somebody chose before", () => {
    const own = applyAppearance(
      tutorial,
      { splitScenes: [{ time: 3, only: 0 }] },
      clip.id,
    );
    const { project } = directClips(own, own.clips, { people, screen });
    expect(inShort(scenesOf(project))).toEqual(
      inShort(scenesOf(planned.project)),
    );
  });
});

describe("a talk of two people", () => {
  const seen = { people: both };

  it("shows whoever talks for a while", () => {
    const { project, switched } = directClips(talk, talk.clips, seen);
    expect(switched).toBe(2);
    const [one, two] = project.clips;
    const who = (clip: Clip, time: number) =>
      sceneAt(scenesOf(project, clip), time)?.only;
    expect([5, 15, 25].map((time) => who(one, time))).toEqual([0, 1, 0]);
    expect([35, 45, 55].map((time) => who(two, time))).toEqual([1, 0, 1]);
    // Both views have found their people first.
    const { splitKeyframes } = projectForClip(project, one);
    expect(isPlanned(splitKeyframes)).toBe(true);
    expect(splitKeyframes![0].parts).toHaveLength(2);
  });

  it("changes when they do", () => {
    const words = wordsFrom([0, 9.7], [10.3, 19.8], [20.2, 30]);
    const spoken = { ...talk, words };
    const { project } = directClips(spoken, [talk.clips[0]], seen);
    const [, second, third] = scenesOf(project).map(({ time }) => time);
    expect(second).toBeCloseTo(10.2, 2);
    expect(third).toBeCloseTo(20.1, 2);
  });

  it("leaves views alone that somebody has aimed", () => {
    const aimed = { ...talk, ...zoomPanel(talk, 0, 130) };
    const { project } = directClips(aimed, [talk.clips[0]], seen);
    const styled = projectForClip(project, project.clips[0]);
    expect(styled.splitKeyframes ?? []).toEqual([]);
    expect(styled.splitZoom).toBe(aimed.splitZoom);
    expect(scenesOf(project).some(({ only }) => only !== undefined)).toBe(true);
    // They wanted to aim them by hand, and have not done it yet.
    const byHand = applyAppearance(talk, { splitKeyframes: [] });
    const same = directClips(byHand, byHand.clips, seen).project;
    for (const clip of same.clips)
      expect(projectForClip(same, clip).splitKeyframes).toEqual([]);
  });

  it("is not about lips while nobody says anything", () => {
    // The second one chews, but only the first one has something to say.
    const words = wordsFrom([0, 9.7], [20.2, 30]);
    const { project } = directClips({ ...talk, words }, [talk.clips[0]], seen);
    const shown = scenesOf(project).map(({ only }) => only);
    expect(shown).toContain(0);
    expect(shown).not.toContain(1);
  });

  it("has to have two people in it", () => {
    for (const who of [
      () => [],
      () => [{ x: 480, y: 420, talks: true }],
      (time: number) =>
        time < 2 ? [{ x: 480 }, { x: 1_440, talks: true }] : [{ x: 480 }],
      (time: number) =>
        time % 30 < 4
          ? [{ x: 480, talks: true }, { x: 1_440 }]
          : [{ x: 480, talks: true }],
    ]) {
      const alone = directClips(talk, talk.clips, { people: peopleWho(who) });
      expect(alone.switched).toBe(0);
      expect(alone.project).toBe(talk);
    }
    expect(directClips(talk, talk.clips, {})).toEqual({
      project: talk,
      ...{ switched: 0, zoomed: 0, restless: 0 },
    });
  });

  it.each<[string, number, (time: number) => 0 | 1]>([
    [
      "an hour of short turns",
      1,
      // They answer after three seconds, after nine, after three, …
      (time) => (time % 12 < 3 ? 0 : 1),
    ],
    ["two hours in which only one of them talks", 2, () => 0],
  ])("gets calmer until %s can be stored", (_, hours, turnAt) => {
    const seconds = hours * 3_600;
    const long: Project = {
      ...createProject("Long talk", seconds, "talk.mp4", 1920, 1080),
      frameMode: "split",
      splitX: 0,
      splitX2: 100,
      clips: [{ id: "all", title: "All", start: 0, end: seconds }],
    };
    const talking = peopleWho((time) => [
      { x: 480, y: 540, talks: turnAt(time) === 0 },
      { x: 1_440, y: 540, talks: turnAt(time) === 1 },
    ]);
    const scenes = directViews(long, long.clips[0], { people: talking })!;
    expect(scenes.length).toBeGreaterThan(100);
    expect(scenes.length).toBeLessThanOrEqual(500);
  });
});

describe("a plan after something has changed", () => {
  const seen = { people, screen };
  const { project: planned } = directClips(tutorial, [clip], seen);
  const zoomAt24 = (project: Project) => sceneAt(scenesOf(project), 24)!;
  const change = (changes: Partial<Project>, project = planned) =>
    planAgain(project, applyAppearance(project, changes), seen);

  it("suits another shape", () => {
    const square = change({ aspect: "1:1" });
    expect(zoomAt24(square)).not.toEqual(zoomAt24(planned));
    expect(isPlanned(scenesOf(square))).toBe(true);
    expect(inShort(scenesOf(square))).toEqual(
      inShort(
        scenesOf(
          directClips({ ...tutorial, aspect: "1:1" }, [clip], seen).project,
        ),
      ),
    );
    // And back again, as if nothing had happened.
    expect(scenesOf(change({ aspect: "9:16" }, square))).toEqual(
      scenesOf(planned),
    );
  });

  it("goes away where it makes no sense, and comes back", () => {
    // Nobody talks. A closer look would only put this behind the big camera.
    const page = fields([2, 30], [2, 17]);
    const seen = {
      people: peopleWho(() => []),
      screen: screenWith(looksAt(60, always(20, 26, page))),
    };
    const first = directClips(tutorial, [clip], seen).project;
    const next = applyAppearance(first, { ...CORNER, splitCornerSize: 60 });
    const corner = planAgain(first, next, seen);
    expect(scenesOf(first)).not.toEqual([]);
    expect(scenesOf(corner)).toEqual([]);
    const back = applyAppearance(corner, {
      aspect: tutorial.aspect,
      splitShape: tutorial.splitShape,
    });
    expect(inShort(scenesOf(planAgain(corner, back, seen)))).toEqual(
      inShort(scenesOf(first)),
    );
  });

  it("suits another room", () => {
    const corner = change({ splitShape: "frame", splitCorner: "bottom-right" });
    expect(isPlanned(scenesOf(corner))).toBe(true);
    expect(zoomAt24(corner)).not.toEqual(zoomAt24(planned));
  });

  it("goes with its views", () => {
    const swapped = planAgain(planned, swapViews(planned), seen);
    expect(isPlanned(scenesOf(swapped))).toBe(true);
    expect(zoomAt24(swapped).closer).toBe(1);
    expect(zoomAt24(swapped).zoom).toBeCloseTo(zoomAt24(planned).zoom!, 6);
  });

  it("stays the same if it has nothing to do with it", () => {
    const captioned = { ...tutorial, cues: [said(0, 60)] };
    const { project: withWords } = directClips(captioned, [clip], seen);
    for (const [before, changes] of [
      [planned, { fontSize: 9 }],
      [planned, { splitChange: "cut" }],
      [planned, { captionPosition: 20 }],
      [withWords, { captionPosition: 20 }],
      [withWords, { fontSize: 9, captionNames: true }],
    ] satisfies [Project, Partial<Project>][]) {
      const next = applyAppearance(before, changes);
      const changesAsked = vi.fn(screen.changes);
      const asked = { people, screen: { ...screen, changes: changesAsked } };
      expect(planAgain(before, next, asked)).toBe(next);
      // It would take too long while somebody moves a slider.
      expect(changesAsked).not.toHaveBeenCalled();
      planAgain(before, applyAppearance(before, { aspect: "1:1" }), asked);
      expect(changesAsked).toHaveBeenCalled();
    }
  });

  it("knows about captions as soon as there are some", () => {
    // Somebody writes something at the end of the screen.
    const low = screenWith(looksAt(60, typing(20, 28, { column: 8, row: 24 })));
    const seen = { people, screen: low };
    const wide = { ...tutorial, ...CORNER, words: [], captionPosition: 80 };
    const { project } = directClips(wide, [clip], seen);
    const captioned = { ...project, cues: [said(0, 60)] };
    const next = planAgain(project, captioned, seen);
    expect(scenesOf(next)).toEqual(
      scenesOf(
        directClips({ ...captioned, clips: [clip] }, [clip], seen).project,
      ),
    );
    const heightAt24 = (project: Project) =>
      placeOf(24 * COLUMNS + 15, project, 24).height;
    const [top, bottom] = captionSpan(captioned)!;
    expect(heightAt24(project)).toBeGreaterThan(top);
    expect(heightAt24(project)).toBeLessThan(bottom);
    const height = heightAt24(next);
    expect(height < top || height > bottom).toBe(true);
  });

  it("stays if somebody has changed it by hand", () => {
    const edited = applyAppearance(
      planned,
      { splitScenes: scenesOf(planned).slice(0, 3) },
      clip.id,
    );
    const square = change({ aspect: "1:1" }, edited);
    expect(scenesOf(square)).toHaveLength(3);
    expect(isPlanned(scenesOf(square))).toBe(false);
  });

  it("stays as long as nobody has looked at all of it", () => {
    const next = applyAppearance(planned, { aspect: "1:1" });
    const half = { people, screen: screenWith([], 30) };
    const waiting = planAgain(planned, next, half);
    expect(zoomAt24(waiting)).toEqual(zoomAt24(planned));
    expect(isPlanned(scenesOf(waiting))).toBe(true);
  });

  it("does not come back without a split screen", () => {
    const next = applyAppearance(planned, { frameMode: "fit" });
    expect(scenesOf(planAgain(planned, next, seen))).toEqual(scenesOf(planned));
  });
});
