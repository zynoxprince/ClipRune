import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { captionSpan } from "../src/lib/caption-render";
import {
  directAsked,
  directClips,
  directViews,
  neededFor,
  planAgain,
  type Seen,
} from "../src/lib/direct-views";
import { cropRect, pictureSpan } from "../src/lib/pictures";
import { markPlanned } from "../src/lib/planned-tracks";
import { frameSize } from "../src/lib/reframe";
import { tidyScenes } from "../src/lib/scenes";
import { COLUMNS, ROWS } from "../src/lib/screen-changes";
import { hasScreen } from "../src/lib/screen-recordings";
import { changeShape } from "../src/lib/text-sizes";
import {
  createProject,
  type Clip,
  type Cue,
  type Project,
} from "../src/lib/types";
import { viewsAt } from "../src/lib/views";
import {
  always,
  EVERYTHING,
  fields,
  looksAt,
  screenWith,
  typing,
} from "./helpers/screens";
import { recorded, SHAPES } from "./helpers/two-pictures";

/** Somebody writes a line, and opens a menu far away from it later on. */
const LINE = { column: 6, row: 20 };
const MENU = fields([36, 43], [2, 9]);
const looks = looksAt(60, typing(8, 16, LINE), always(30, 34, MENU));
const seen: Seen = { screen: screenWith(looks) };
const film = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Demo", 60, "demo.mp4", 1_920, 1_080),
  clips: [{ id: "one", title: "One", start: 0, end: 60 }],
  screenOnly: true,
  ...{ frameMode: "fit", aspect: "9:16" },
  ...changes,
});
const scenesOf = (project: Project, index = 0) =>
  projectForClip(project, project.clips[index]).cropScenes;
const direct = (project: Project, known = seen) =>
  directClips(project, project.clips, known);
const said = (from: number, to: number): Cue => ({
  ...{ id: `said-${from}`, start: from, end: to },
  text: "Somebody says something",
});

/** Which fields of the screen are seen at a moment, and from how close. */
function seenAt(project: Project, time: number) {
  const styled = projectForClip(project, project.clips[0]);
  const frame = frameSize(styled);
  const [{ pictures, place, focus, zoom }] = viewsAt(styled, time, frame);
  const { sx, sy, sw, sh } = cropRect(pictures, styled, place, focus, zoom);
  const span = pictureSpan(pictures, styled.width, focus.x);
  const isSeen = (field: number) => {
    const x = span.left + (((field % COLUMNS) + 0.5) / COLUMNS) * span.width;
    const y = ((Math.floor(field / COLUMNS) + 0.5) / ROWS) * styled.height;
    return x > sx && x < sx + sw && y > sy && y < sy + sh;
  };
  return { isSeen, scale: place.width / sw };
}
const typed = (time: number) =>
  LINE.row * COLUMNS + LINE.column + Math.floor((time - 8) * 2);

/** A film of somebody: a bit of everything changes all the time. */
const alive: Seen = {
  screen: screenWith(
    looksAt(60, (_, look) =>
      EVERYTHING.filter((field) => (field * 7 + look * 5) % 11 === 0),
    ),
  ),
};

const LAYOUTS: Project["frameMode"][] = ["fit", "fill", "card"];
const EVERY = LAYOUTS.flatMap((frameMode) =>
  SHAPES.map((aspect) => ({ frameMode, aspect })),
);

describe("a recorded screen that has the frame for itself", () => {
  it.each(EVERY)("zooms in where something happens: %o", (layout) => {
    const made = direct(film(layout));
    expect(made).toMatchObject({ switched: 0, zoomed: 1, restless: 0 });
    const { project } = made;
    const [first, writing, choosing, calm] = [0, 14, 32, 50].map((time) =>
      seenAt(project, time),
    );
    for (let time = 8; time <= 16; time += 0.5)
      expect(seenAt(project, time).isSeen(typed(time))).toBe(true);
    expect(MENU.filter(choosing.isSeen)).toEqual(MENU);
    const closer = [writing, choosing].map(({ scale }) => scale / first.scale);
    if (layout.frameMode === "fit") {
      expect(Math.min(...closer)).toBeGreaterThan(1.3);
      // While nothing happens, all of the screen is there.
      expect(EVERYTHING.filter(calm.isSeen)).toEqual(EVERYTHING);
      // A frame that is filled goes on like that, and is never blurred.
    } else expect(Math.min(...closer)).toBeGreaterThan(0.99);
    // It is stored with the clip, in order, and says when it is in the video.
    const scenes = scenesOf(project)!;
    expect(scenes[0].time).toBeGreaterThan(7);
    expect(project.clips[0].appearance).toEqual({ cropScenes: scenes });
    expect(tidyScenes(scenes)).toEqual(scenes);
    expect(scenes.some(({ closer }) => closer !== undefined)).toBe(false);
  });

  it("needs nobody who looks for faces", () => {
    expect(neededFor(film())).toEqual({ people: false, screen: true });
    expect(neededFor(recorded())).toEqual({ people: true, screen: true });
    expect(neededFor(film({ frameMode: "split" }))).toEqual({
      ...{ people: true, screen: false },
    });
    const sights = () => {
      throw new Error("Nobody has looked for faces.");
    };
    const people = { knows: () => false, sights };
    expect(direct(film(), { ...seen, people }).zoomed).toBe(1);
  });

  it("stays as it is while nothing happens in one place", () => {
    const still: Seen = { screen: screenWith(looksAt(60)) };
    const slides: Seen = {
      screen: screenWith(looksAt(60, always(10, 10.2, EVERYTHING))),
    };
    for (const known of [still, slides])
      for (const layout of EVERY) {
        const before = film(layout);
        const made = direct(before, known);
        expect(made).toEqual({
          project: before,
          ...{ switched: 0, zoomed: 0, restless: 0 },
        });
        expect(made.project).toBe(before);
      }
    // Without a look at it, nobody knows.
    expect(directViews(film(), film().clips[0], {})).toBeUndefined();
  });

  it("only looks at the screen if a camera has another picture", () => {
    const both = recorded({ frameMode: "fill", cropX: 20, aspect: "4:5" });
    const { project, zoomed } = direct(both);
    expect(zoomed).toBe(1);
    expect(seenAt(project, 14).isSeen(typed(14))).toBe(true);
    for (const { points } of scenesOf(project)!)
      for (const { x } of points ?? []) expect(x).toBeLessThan(50);
  });

  it("is no film of somebody, unless it is known to be a screen", () => {
    const unknown = film({ screenOnly: undefined });
    expect(hasScreen(unknown)).toBe(false);
    const made = direct(unknown, alive);
    expect(made).toMatchObject({ switched: 0, zoomed: 0, restless: 1 });
    expect(made.project).toBe(unknown);
    // What stands still between what happens can be any screen.
    expect(direct(unknown)).toMatchObject({ zoomed: 1, restless: 0 });
    for (const known of [film(), recorded({ frameMode: "card" })]) {
      expect(hasScreen(known)).toBe(true);
      expect(direct(known, alive).restless).toBe(0);
    }
  });

  it("is the same project if it is like that already", () => {
    const { project } = direct(film());
    const again = direct(project);
    expect(again.project).toBe(project);
    expect(again.zoomed).toBe(1);
  });

  it("takes the place of what somebody chose before", () => {
    const own = film({
      clips: [
        {
          ...{ id: "one", title: "One", start: 0, end: 60 },
          appearance: { cropScenes: [{ time: 5, only: 0, zoom: 80 }] },
        },
      ],
    });
    expect(scenesOf(direct(own).project)).toEqual(
      scenesOf(direct(film()).project),
    );
    // Nothing to look closer at is no reason to throw it away.
    const still: Seen = { screen: screenWith(looksAt(60)) };
    expect(direct(own, still).project).toBe(own);
  });

  it("does not get lost in an hour in which something happens all the time", () => {
    const busy = looksAt(3_600, (time) => {
      const place = Math.floor(time / 4);
      return fields(
        [(place * 11) % 40, ((place * 11) % 40) + 6],
        [(place * 7) % 22, ((place * 7) % 22) + 3],
      );
    });
    const long = film({ duration: 3_600 });
    const scenes = directViews(
      long,
      { ...long.clips[0], end: 3_600 },
      { screen: screenWith(busy) },
    )!;
    expect(scenes.length).toBeGreaterThan(100);
    expect(scenes.length).toBeLessThanOrEqual(500);
  });
});

describe("a video of which nobody knew that it is a recorded screen", () => {
  const [one] = film().clips;
  const unknown = (changes: Partial<Project> = {}) =>
    film({ screenOnly: undefined, frameMode: undefined, ...changes });
  const ask = (project: Project, known = seen) =>
    directAsked(project, [project.clips[0]], known);

  it("is seen like any other of them once somebody has said so", () => {
    const made = ask(unknown());
    expect(made).toMatchObject({ zoomed: 1, restless: 0 });
    const { project } = made;
    expect(project).toMatchObject({
      ...{ screenOnly: true, frameMode: "fit", frameBackground: "blur" },
    });
    expect(scenesOf(project)).toEqual(scenesOf(direct(film()).project));
    expect(ask(project).project).toBe(project);
    const solid = ask(unknown({ frameBackground: "solid" }));
    expect(solid.project.frameBackground).toBe("solid");
  });

  it("stays as it is while there is nothing to look closer at", () => {
    const still: Seen = { screen: screenWith(looksAt(60)) };
    const before = unknown();
    for (const known of [still, alive])
      expect(ask(before, known).project).toBe(before);
    expect(ask(before, alive).restless).toBe(1);
  });

  it.each([
    { frameMode: "fill" },
    { frameMode: "card" },
    { cropX: 80 },
    { cropY: 10 },
    { cropZoom: 120 },
    { cropKeyframes: [{ time: 4, x: 10, y: 50 }] },
  ] satisfies Partial<Project>[])("keeps its layout with %o", (chosen) => {
    const before = unknown(chosen);
    const { project, zoomed } = ask(before);
    expect(zoomed).toBe(1);
    expect(project).toEqual({
      ...{ ...before, screenOnly: true },
      clips: [{ ...one, appearance: { cropScenes: scenesOf(project) } }],
    });
    expect(MENU.filter(seenAt(project, 32).isSeen)).toEqual(MENU);
  });

  it("only shows all of those clips that nobody has framed", () => {
    const followed = [{ time: 4, x: 10, y: 50 }];
    markPlanned(followed);
    const others: Clip["appearance"][] = [
      { cropX: 80 },
      { cropKeyframes: [{ time: 4, x: 10, y: 50 }] },
      { cropScenes: [{ time: 9, only: 0, zoom: 150 }] },
      { frameMode: "split" },
      // Nobody has chosen what is seen in these.
      undefined,
      { accent: "#ff0000", cropX: 50, cropY: 50 },
      { cropKeyframes: followed },
      { cropScenes: [] },
    ];
    const clips = others.map((appearance, index) => ({
      ...{ ...one, id: `other-${index}` },
      ...(appearance && { appearance }),
    }));
    const { project } = ask(unknown({ clips: [one, ...clips] }));
    const [, ...after] = project.clips;
    const modes = after.map((clip) => projectForClip(project, clip).frameMode);
    expect(modes).toEqual([
      ...["fill", "fill", "fill", "split"],
      ...["fit", "fit", "fit", "fit"],
    ]);
    for (const [index, clip] of after.entries()) {
      expect(clip).toMatchObject(clips[index]);
      if (modes[index] === "fit") expect(clip).toBe(clips[index]);
    }
  });

  it("is none because two people in it are seen one after the other", () => {
    const talk = unknown({ frameMode: "split" });
    const { project } = ask(talk);
    expect(project).toBe(talk);
    expect(hasScreen(project)).toBe(false);
  });
});

describe("captions in front of a recorded screen", () => {
  it("never hide what happens if there is a way", () => {
    const captioned = film({ cues: [said(0, 60)], captionPosition: 70 });
    const heightOf = (project: Project) => {
      const styled = projectForClip(project, project.clips[0]);
      const frame = frameSize(styled);
      const [{ pictures, place, focus, zoom }] = viewsAt(styled, 14, frame);
      const { sy, sh } = cropRect(pictures, styled, place, focus, zoom);
      const y = ((LINE.row + 0.5) / ROWS) * styled.height;
      return (place.y + ((y - sy) / sh) * place.height) / frame.height;
    };
    const [top, bottom] = captionSpan(captioned)!;
    const [unknown, known] = [film({ captionPosition: 70 }), captioned].map(
      (project) => 100 * heightOf(direct(project).project),
    );
    expect(unknown).toBeGreaterThan(top);
    expect(unknown).toBeLessThan(bottom);
    expect(known < top || known > bottom).toBe(true);
    // Those in other clips are not in the way.
    expect(
      scenesOf(direct({ ...captioned, cues: [said(80, 90)] }).project),
    ).toEqual(scenesOf(direct(film()).project));
  });
});

describe("a plan for a screen after something has changed", () => {
  const planned = direct(film()).project;
  const change = (
    changes: Partial<Project>,
    before = planned,
    known: Seen = seen,
  ) => planAgain(before, applyAppearance(before, changes), known);
  const like = (project: Project) =>
    scenesOf(direct({ ...project, clips: film().clips }).project);

  it("suits another shape", () => {
    for (const aspect of SHAPES) {
      const next = planAgain(planned, changeShape(planned, aspect), seen);
      expect(scenesOf(next)).toEqual(like(next));
      expect(seenAt(next, 14).isSeen(typed(14))).toBe(true);
    }
    const square = planAgain(planned, changeShape(planned, "1:1"), seen);
    expect(scenesOf(square)).not.toEqual(scenesOf(planned));
  });

  it("suits any other layout with one view", () => {
    for (const frameMode of ["fill", "card"] as const) {
      const next = change({ frameMode });
      expect(scenesOf(next)).toEqual(like(next));
      expect(scenesOf(next)).not.toEqual(scenesOf(planned));
      expect(scenesOf(change({ frameMode: "fit" }, next))).toEqual(
        scenesOf(planned),
      );
    }
  });

  it("has nothing to do with two views", () => {
    const split = change({ frameMode: "split" });
    expect(scenesOf(split)).toBe(scenesOf(planned));
    expect(split.clips[0].appearance).not.toHaveProperty("splitScenes");
    expect(scenesOf(change({ frameMode: "fit" }, split))).toBe(
      scenesOf(planned),
    );
  });

  it("stays the same while somebody tries out texts and colors", () => {
    const captioned = film({ cues: [said(0, 60)] });
    const { project } = direct(captioned);
    for (const changes of [
      { fontSize: 9 },
      { captionPosition: 30 },
      { captionStyle: "wordpop" },
      { headlineSize: 9 },
      { frameBackground: "solid" },
      { accent: "#ff0000" },
      { evenLoudness: true },
    ] satisfies Partial<Project>[])
      expect(scenesOf(change(changes, project))).toBe(scenesOf(project));
  });

  it("knows about captions as soon as there are some", () => {
    const captioned = { ...planned, cues: [said(4, 50)] };
    const next = planAgain(planned, captioned, seen);
    expect(scenesOf(next)).toEqual(like(captioned));
    expect(scenesOf(next)).not.toEqual(scenesOf(planned));
    // Without them, everything is back where it was.
    expect(scenesOf(change({ captionStyle: "none" }, next))).toEqual(
      scenesOf(planned),
    );
    const elsewhere = { ...planned, cues: [said(70, 80)] };
    expect(scenesOf(planAgain(planned, elsewhere, seen))).toBe(
      scenesOf(planned),
    );
  });

  it("stays if somebody has changed it by hand, or nobody has seen it all", () => {
    const [first, ...others] = scenesOf(planned)!;
    const byHand = applyAppearance(
      planned,
      { cropScenes: [{ ...first, zoom: 50 }, ...others] },
      "one",
    );
    expect(scenesOf(change({ frameMode: "card" }, byHand))).toBe(
      scenesOf(byHand),
    );
    const half: Seen = { screen: screenWith(looks, 30) };
    for (const known of [half, {}])
      expect(scenesOf(change({ frameMode: "card" }, planned, known))).toBe(
        scenesOf(planned),
      );
  });
});
