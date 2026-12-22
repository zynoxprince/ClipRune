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
import { frameRect } from "../src/lib/framing";
import { zoomTo } from "../src/lib/reframe";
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
    const own: Clip = { ...one, appearance: { frameMode: "split" } };
    expect(cannotFollow(project, own, true)).toMatch(/Choose Fill frame/);
    const split: Project = { ...project, frameMode: "split" };
    expect(
      cannotFollow(split, { ...one, appearance: { frameMode: "fill" } }, true),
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
  });

  it("does so in every shape of a batch", () => {
    const [, square, wide] = videosOf(
      followed,
      clipOf(followed, "one"),
      ["own", "1:1", "16:9"],
      pair,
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

describe("telling people about it", () => {
  const plan = {
    points: [],
    people: 1,
    switches: 0,
    cuts: 0,
    seconds: 40,
    empty: 0,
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

  it("says how far a search is", () => {
    const search = { stage: "looking", done: 199, total: 200 } as const;
    expect(describeSearch(search)).toBe("Looking for faces… 99%");
    expect(describeSearch({ ...search, done: 200 })).toBe(
      "Looking for faces… 100%",
    );
    expect(describeSearch({ stage: "loading", done: 0, total: 0 })).toBe(
      "Loading the face model…",
    );
  });
});
