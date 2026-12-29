import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { videosOf } from "../src/lib/export-shapes";
import {
  cannotFollow,
  describeFraming,
  describeSearch,
  followAgain,
  followFaces,
  framedAlike,
} from "../src/lib/follow-faces";
import { splitViewAt } from "../src/lib/split-view";
import { frameRect } from "../src/lib/framing";
import {
  cornerRoom,
  followProject,
  HALVES,
  keepAims,
  WIDE_FIRST,
  WIDE_SECOND,
  zoomTo,
} from "../src/lib/reframe";
import {
  ASPECTS,
  createProject,
  type Clip,
  type Project,
} from "../src/lib/types";
import { looksAt, type Seen } from "./helpers/people";

const project: Project = {
  ...createProject("Interview", 60, "talk.mp4", 1920, 1080),
  clips: [
    { id: "one", title: "One", start: 0, end: 10 },
    { id: "two", title: "Two", start: 20, end: 30 },
    { id: "three", title: "Three", start: 40, end: 50 },
  ],
};
const [one, two] = project.clips;

/** One person at a time, who changes places after 15 seconds. */
const talk = (time: number): Seen[] => [{ x: time < 15 ? 500 : 1_400, y: 500 }];
const peopleWho = (who: (time: number) => readonly Seen[], known = 60) => ({
  knows: (ranges: readonly { end: number }[]) =>
    ranges.every(({ end }) => end <= known),
  sights: (ranges: readonly { start: number; end: number }[]) =>
    ranges.map(({ start, end }) => ({
      start,
      end,
      looks: looksAt(start, end, who),
      cuts: [],
    })),
});
const people = peopleWho(talk);

/** What the middle of the crop shows, in pixels of the source. */
function middleAt(project: Project, clip: Clip, time: number) {
  const styled = projectForClip(project, clip);
  const { x, y } = cropFocusAtTime(styled, time);
  const { sx, sw } = frameRect(
    styled.width,
    styled.height,
    ASPECTS[styled.aspect] * 1000,
    1000,
    "fill",
    x,
    y,
    (styled.cropZoom ?? 100) / 100,
  );
  return sx + sw / 2;
}
const clipOf = (project: Project, id: string) =>
  project.clips.find((clip) => clip.id === id)!;

describe("whether a clip can follow somebody", () => {
  it.each<[string, Parameters<typeof cannotFollow>, RegExp | undefined]>([
    ["in the sample", [{ ...project, demo: true }, one, true], /Import a/],
    ["without a clip", [project, undefined, true], /Select a clip/],
    ["without the video", [project, one, false], /Reattach/],
    [
      "that shows all of the video",
      [{ ...project, frameMode: "fit" }, one, true],
      /Choose Fill frame/,
    ],
    [
      "that is as wide as the video",
      [{ ...project, aspect: "16:9" }, one, true],
      /shows the full source/,
    ],
    [
      "that is divided, however wide it is",
      [{ ...project, aspect: "16:9", frameMode: "split" }, one, true],
      undefined,
    ],
    [
      "that is zoomed in",
      [{ ...project, aspect: "16:9", cropZoom: 120 }, one, true],
      undefined,
    ],
    ["that is upright", [project, one, true], undefined],
    [
      "on a card that shows all of the video",
      [{ ...project, frameMode: "card" }, one, true],
      /Choose another shape/,
    ],
    [
      "on a card with a shape of its own",
      [{ ...project, frameMode: "card", cardShape: "1:1" }, one, true],
      undefined,
    ],
    [
      "without a picture",
      [{ ...project, audioOnly: true }, one, true],
      /nobody to follow/,
    ],
  ])("%s", (_, given, reason) => {
    const said = cannotFollow(...given);
    if (reason) expect(said).toMatch(reason);
    else expect(said).toBeUndefined();
  });

  it("goes by the clip's own look", () => {
    const own: Clip = { ...one, appearance: { frameMode: "fit" } };
    expect(cannotFollow(project, own, true)).toMatch(/Choose Fill frame/);
    const whole: Project = { ...project, frameMode: "fit" };
    expect(
      cannotFollow(whole, { ...one, appearance: { frameMode: "fill" } }, true),
    ).toBeUndefined();
  });
});

describe("whether two clips are framed alike", () => {
  const alike = (changes: Partial<Project>, own: Partial<Clip> = {}) =>
    framedAlike(
      { project, clip: one },
      { project: { ...project, ...changes }, clip: { ...one, ...own } },
    );

  it("has nothing to do with words and colors", () => {
    expect(
      alike(
        { accent: "#ff0000", captionStyle: "clean", name: "Another" },
        { title: "Better", hook: "Look" },
      ),
    ).toBe(true);
    // Shorter pauses leave the camera where it is.
    const cuts: Clip["cuts"] = [{ start: 3, end: 3.4, kind: "pause" }];
    expect(alike({}, { cuts })).toBe(true);
    // This says the same as saying nothing.
    expect(alike({ cropZoom: 100, cropY: 50, frameMode: "fill" })).toBe(true);
  });

  it.each<[string, Partial<Project>, Partial<Clip>]>([
    ["length", {}, { end: 9 }],
    ["moments", {}, { cuts: [{ start: 3, end: 6, kind: "manual" }] }],
    ["shape", { aspect: "1:1" }, {}],
    ["zoom", {}, { appearance: { cropZoom: 150 } }],
    ["focus", { cropX: 20 }, {}],
    ["movement", { cropKeyframes: [{ time: 0, x: 1, y: 50 }] }, {}],
    ["layout", { frameMode: "fit" }, {}],
    ["card", { frameMode: "card", cardShape: "1:1" }, {}],
    ["video", { width: 1280 }, {}],
    ["id", {}, { id: "copy" }],
  ])("depends on their %s", (_, changes, own) => {
    expect(alike(changes, own)).toBe(false);
  });
});

describe("following faces in clips", () => {
  it("gives each clip its own focus points, and nothing else", () => {
    const { project: next, followed } = followFaces(
      project,
      [one, two],
      people,
    );
    expect(followed).toBe(2);
    expect(middleAt(next, clipOf(next, "one"), 5)).toBeCloseTo(500, 0);
    expect(middleAt(next, clipOf(next, "two"), 25)).toBeCloseTo(1_400, 0);
    expect(clipOf(next, "one").appearance).toEqual({
      cropKeyframes: expect.any(Array),
    });
    expect(clipOf(next, "three")).toBe(project.clips[2]);
    expect(next.cropKeyframes).toBeUndefined();
  });

  it("changes nothing where it did all of this before", () => {
    const { project: next } = followFaces(project, project.clips, people);
    const again = followFaces(next, next.clips, people);
    expect(again.followed).toBe(3);
    expect(again.project).toBe(next);
  });

  it("leaves clips alone in which nobody is to be seen", () => {
    const empty = peopleWho((time) => (time < 15 ? talk(time) : []));
    const { project: next, followed } = followFaces(
      project,
      project.clips,
      empty,
    );
    expect(followed).toBe(1);
    expect(clipOf(next, "two")).toBe(two);
  });

  it("leaves a clip alone in which there is too much going on", () => {
    const long: Project = {
      ...project,
      duration: 3_000,
      clips: [{ id: "film", title: "Film", start: 0, end: 3_000 }, two],
    };
    const place = (time: number) => (Math.floor(time) % 2 ? 400 : 1_500);
    const { sights } = peopleWho((time) => [{ x: place(time) }]);
    const film = {
      sights: (ranges: Parameters<typeof sights>[0]) =>
        sights(ranges).map((sight) => ({
          ...sight,
          cuts: Array.from({ length: 2_999 }, (_, index) => index + 1).filter(
            (cut) => cut > sight.start && cut < sight.end,
          ),
        })),
    };
    const { project: next, followed } = followFaces(long, long.clips, film);
    expect(followed).toBe(1);
    expect(clipOf(next, "film")).toBe(long.clips[0]);
    expect(clipOf(next, "two").appearance?.cropKeyframes).toBeDefined();
  });
});

describe("following faces when the picture changes", () => {
  /** Two people who fit into a square, but not into something narrower. */
  const pair = peopleWho((time) => [
    { x: 700, talks: time < 5 },
    { x: 1_200, talks: time >= 5 },
  ]);
  const followed = followFaces(project, [one], pair).project;
  const at = (project: Project, time: number) =>
    middleAt(project, clipOf(project, "one"), time);

  it("shows more people as soon as there is room", () => {
    expect(at(followed, 2)).toBeCloseTo(700, 0);
    expect(at(followed, 8)).toBeCloseTo(1_200, 0);
    const square = applyAppearance(followed, { aspect: "1:1" });
    const next = followAgain(followed, square, pair);
    for (const time of [2, 8]) expect(at(next, time)).toBeCloseTo(950, 0);
    // And back again.
    const upright = applyAppearance(next, { aspect: "9:16" });
    expect(followAgain(next, upright, pair)).toEqual(followed);
  });

  it("stays with them when a clip gets the look of the others again", () => {
    const own = { aspect: "1:1", accent: "#ff0000", volume: 80 } as const;
    const styled = followAgain(
      followed,
      applyAppearance(followed, own, "one"),
      pair,
    );
    expect(at(styled, 2)).toBeCloseTo(950, 0);
    const like = followProject(styled, "picture", "one");
    expect(clipOf(like, "one").appearance).toEqual({
      cropKeyframes: expect.any(Array),
      volume: 80,
    });
    const next = followAgain(styled, like, pair);
    expect(at(next, 2)).toBeCloseTo(700, 0);
    expect(at(next, 8)).toBeCloseTo(1_200, 0);
    expect(next.clips.slice(1)).toEqual(followed.clips.slice(1));
    // What somebody has aimed by hand still looks at the same place.
    const byHand = applyAppearance(
      followed,
      { cropKeyframes: [{ time: 0, x: 40, y: 50 }] },
      "one",
    );
    const wider = keepAims(byHand, applyAppearance(byHand, own, "one"), "one");
    expect(at(followProject(wider, "picture", "one"), 2)).toBeCloseTo(
      at(wider, 2),
      0,
    );
    expect(followProject(styled, "picture", "gone")).toBe(styled);
  });

  it("goes by the shape of a card, not by what is around it", () => {
    const card = applyAppearance(followed, {
      frameMode: "card",
      cardShape: "1:1",
    });
    const next = followAgain(followed, card, pair);
    const [first] = clipOf(next, "one").appearance!.cropKeyframes!;
    const { sx, sw } = frameRect(1920, 1080, 1000, 1000, "fill", first.x);
    expect(sx + sw / 2).toBeCloseTo(950, 0);
    // A card has the same shape in every frame, so its crop stays.
    const wide = applyAppearance(next, { aspect: "16:9" });
    expect(followAgain(next, wide, pair)).toBe(wide);
  });

  it("stays with a face that gets bigger", () => {
    const next = followAgain(followed, zoomTo(followed, 220), pair);
    expect(at(next, 2)).toBeCloseTo(700, 0);
    expect(at(next, 8)).toBeCloseTo(1_200, 0);
    expect(clipOf(next, "two")).toEqual(two);
    // Close to an edge, only a smaller crop can have a face in its middle.
    const aside = peopleWho(() => [{ x: 170 }]);
    const { project: edge } = followFaces(project, [one], aside);
    expect(at(edge, 5)).toBeGreaterThan(280);
    expect(at(followAgain(edge, zoomTo(edge, 220), aside), 5)).toBeCloseTo(
      170,
      0,
    );
  });

  it("does so in every shape of a batch", () => {
    const [, square, wide] = videosOf(
      followed,
      clipOf(followed, "one"),
      ["own", "1:1", "16:9"],
      { people: pair },
    );
    expect(square.aspect).toBe("1:1");
    for (const time of [2, 8])
      expect(middleAt(followed, square.clip, time)).toBeCloseTo(950, 0);
    // All of it is there to be seen, so there is nothing to follow.
    expect(middleAt(followed, wide.clip, 2)).toBe(960);
    // Without the video, the faces are still inside of the picture.
    const [plain] = videosOf(followed, clipOf(followed, "one"), ["1:1"]);
    for (const [time, x] of [
      [2, 700],
      [8, 1_200],
    ])
      expect(Math.abs(middleAt(followed, plain.clip, time) - x)).toBeLessThan(
        540 - 60,
      );
  });

  it("does not touch what somebody changed by hand", () => {
    const own = clipOf(followed, "one").appearance!.cropKeyframes!;
    const byHand = applyAppearance(
      followed,
      { cropKeyframes: own.map((point) => ({ ...point })) },
      "one",
    );
    const square = applyAppearance(byHand, { aspect: "1:1" });
    expect(followAgain(byHand, square, pair)).toBe(square);
  });

  it("has to know who is there", () => {
    const square = applyAppearance(followed, { aspect: "1:1" });
    expect(followAgain(followed, square)).toBe(square);
    const forgetful = { ...pair, knows: () => false };
    expect(followAgain(followed, square, forgetful)).toBe(square);
  });

  it("does nothing when something else changes", () => {
    const red = applyAppearance(followed, { accent: "#ff0000" });
    expect(followAgain(followed, red, pair)).toBe(red);
    const whole = applyAppearance(followed, { frameMode: "fit" });
    expect(followAgain(followed, whole, pair)).toBe(whole);
    // The points are still there when the frame is filled again.
    const filled = applyAppearance(whole, { frameMode: "fill" });
    expect(at(followAgain(whole, filled, pair), 2)).toBeCloseTo(700, 0);
  });
});

describe("a split screen that follows people", () => {
  /** Far enough apart to have half of a frame each. */
  const pair = peopleWho((time) => [
    { x: 480, talks: time < 5 },
    { x: 1_440, talks: time >= 5 },
  ]);
  const split = applyAppearance(project, { frameMode: "split" });
  const { project: next, followed } = followFaces(split, [one], pair);
  const shared = (project: Project, id = "one") =>
    splitViewAt(projectForClip(project, clipOf(project, id)), 5).length;

  it("gives both of them a half, and nothing else changes", () => {
    expect(followed).toBe(1);
    expect(clipOf(next, "one").appearance).toEqual({
      splitKeyframes: expect.any(Array),
    });
    expect(shared(next)).toBe(2);
    expect(followFaces(next, [clipOf(next, "one")], pair).project).toBe(next);
  });

  it("goes from one layout to the other, and back", () => {
    const filled = followAgain(
      next,
      applyAppearance(next, { frameMode: "fill" }),
      pair,
    );
    expect(middleAt(filled, clipOf(filled, "one"), 2)).toBeCloseTo(480, 0);
    expect(middleAt(filled, clipOf(filled, "one"), 8)).toBeCloseTo(1_440, 0);
    const again = followAgain(
      filled,
      applyAppearance(filled, { frameMode: "split" }),
      pair,
    );
    expect(shared(again)).toBe(2);
    expect(clipOf(again, "two")).toEqual(two);
  });

  it("does so in other shapes, but not where somebody did it by hand", () => {
    const [, wide] = videosOf(next, clipOf(next, "one"), ["own", "16:9"], {
      people: pair,
    });
    const track = (clip: Clip) => clip.appearance?.splitKeyframes;
    expect(track(wide.clip)).not.toEqual(track(clipOf(next, "one")));
    const points = structuredClone(track(clipOf(next, "one")));
    const byHand = applyAppearance(next, { splitKeyframes: points }, "one");
    const square = applyAppearance(byHand, { aspect: "1:1" });
    expect(followAgain(byHand, square, pair)).toBe(square);
    // Their own aims for this layout stay when they come back to it.
    const { project: filled } = followFaces(
      applyAppearance(byHand, { frameMode: "fill" }),
      [clipOf(byHand, "one")],
      pair,
    );
    const back = applyAppearance(filled, { frameMode: "split" });
    expect(followAgain(filled, back, pair)).toBe(back);
  });

  it("gives a screen the wide view, whenever there is one", () => {
    /** A small camera picture in the lower left of a game. */
    const camera = peopleWho(() => [{ x: 250, y: 880, size: 100 }]);
    const change = (from: Project, changes: Partial<Project>) => {
      const next = applyAppearance(from, changes);
      return followAgain(from, keepAims(from, next), camera);
    };
    /** Which view is close to the face. */
    const face = (project: Project) =>
      splitViewAt(projectForClip(project, clipOf(project, "one")), 5).map(
        ({ zoom = 100 }) => (zoom > 200 ? "face" : "game"),
      );
    const { project: halves } = followFaces(split, [one], camera);
    expect(face(halves)).toEqual(["face", "game"]);
    const top = change(halves, WIDE_FIRST);
    expect(face(top)).toEqual(["game", "face"]);
    expect(face(change(top, WIDE_SECOND))).toEqual(["face", "game"]);
    const corner = change(top, cornerRoom(top));
    expect(face(corner)).toEqual(["game", "face"]);
    // The small view is as close in every frame, and no less planned for that.
    const wide = change(corner, { aspect: "16:9", ...HALVES });
    expect(face(wide)).toEqual(["face", "game"]);
    const portrait = change(change(corner, { aspect: "16:9" }), {
      aspect: "4:5",
    });
    expect(face(change(portrait, WIDE_SECOND))).toEqual(["face", "game"]);
  });

  it("goes on when a new plan is what was there already", () => {
    const track = structuredClone(clipOf(next, "one").appearance);
    const restored = applyAppearance(split, { ...track }, "one");
    const wider = applyAppearance(restored, WIDE_FIRST);
    // After opening a project again, nobody knows who has aimed it.
    expect(followAgain(restored, wider, pair)).toBe(wider);
    const again = followFaces(restored, [clipOf(restored, "one")], pair);
    expect(again.project).toBe(restored);
    expect(followAgain(restored, wider, pair)).not.toBe(wider);
  });

  it("knows whether two of them show the same", () => {
    const like = (other: Project) =>
      framedAlike(
        { project: next, clip: clipOf(next, "one") },
        { project: other, clip: clipOf(other, "one") },
      );
    expect(like(applyAppearance(next, { accent: "#ff0000" }))).toBe(true);
    expect(like(applyAppearance(next, { cropKeyframes: [] }))).toBe(true);
    expect(like(applyAppearance(next, { splitZoom: 150 }))).toBe(false);
    expect(like(applyAppearance(next, WIDE_FIRST))).toBe(false);
    expect(like(applyAppearance(next, HALVES))).toBe(true);
    expect(like(split)).toBe(false);
  });
});

describe("telling people about it", () => {
  const plan = {
    points: [],
    people: 1,
    switches: 0,
    cuts: 0,
    seconds: 40,
    empty: 0,
    shared: 0,
  };

  it("names what happens in the picture, and nothing else", () => {
    expect(describeFraming(plan)).toEqual([
      "The crop stays with whoever is there, and follows along.",
    ]);
    expect(
      describeFraming({
        ...plan,
        people: 3,
        switches: 1,
        cuts: 4,
        empty: 12.3,
      }),
    ).toEqual([
      "Up to 3 people are there at once. The crop turns once, to whoever seems to talk.",
      "The camera changes 4 times in this clip, and the crop with it.",
      "Nobody is found for 12 of 40 seconds. The crop goes back to where it was aimed by hand.",
    ]);
    expect(describeFraming({ ...plan, people: 2 })[0]).toMatch(/They fit/);
  });

  it("says who gets which part of a split screen", () => {
    const notes = [
      { people: 1, shared: 0 },
      { people: 1, shared: 40 },
      { people: 2, shared: 0 },
      { people: 2, shared: 39.8 },
      { people: 3, shared: 24 },
    ].map((found) => describeFraming({ ...plan, ...found }, true).join(" "));
    expect(notes).toEqual([
      "There is never more than one person at once, who then has the whole frame.",
      "The face is in one view, and what is next to it in the other.",
      "These people are too close together to divide the frame between them, so whoever seems to talk has all of it.",
      "Two people share the frame all the time.",
      "Two people share the frame for 24 of 40 seconds. Whoever is there alone has all of it. Up to 3 people are there at once. Whoever seems to talk is always one of the two.",
    ]);
  });

  it("says how far a search is", () => {
    const says = (what: "faces" | "screen", done?: number) =>
      describeSearch({
        what,
        progress: {
          stage: done === undefined ? "loading" : "looking",
          done: done ?? 0,
          total: 200,
        },
      });
    expect(says("faces")).toBe("Loading the face model…");
    expect(says("faces", 199)).toBe("Looking for faces… 99%");
    expect(says("faces", 200)).toBe("Looking for faces… 100%");
    expect(says("screen")).toBe("Opening the video…");
    expect(says("screen", 50)).toBe("Watching the screen… 25%");
  });
});
