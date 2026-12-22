import { MAX_CROP_KEYFRAMES } from "./crop-motion";
import { greatest, type Face, type Person } from "./face-tracks";
import {
  lensFor,
  moveTo,
  type Box,
  type Crop,
  type Lens,
  type Size,
  type Step,
  type View,
} from "./lens";
import {
  atOnce,
  closest,
  JUMP,
  shotsOf,
  worthShowing,
  type Shot,
  type Sight,
} from "./shots";
import { whoTalks, type Speech } from "./speaker-framing";
import { shareFrame } from "./split-people";
import type { CropKeyframe, SplitKeyframe } from "./types";

export type { Crop, Sight };
type Found = {
  /** The most people that were to be seen at once. */
  people: number;
  /** How often it changes from one person to another, without a camera cut. */
  switches: number;
  cuts: number;
  /** Seconds, how many of them show nobody, and how many show two views. */
  seconds: number;
  empty: number;
  shared: number;
};
export type FramingPlan = Found & {
  /** Where to look when; empty if there is nobody to look at. */
  points: CropKeyframe[];
};
export type SplitPlan = Found & { points: SplitKeyframe[] };

/** People fit into one picture with this much room around, in face widths. */
const ROOM = 0.4;
/** Somebody else is shown just before they begin to speak. */
const LEAD = 0.1;
const EARLIER = 0.8;
const LATER = 0.6;
/** Nobody is shown for a shorter time, in seconds. */
const SHORTEST = 0.4;
/** Between two parts of a clip nobody sees the camera move, in seconds. */
const UNSEEN = 0.5;
/** Somebody who was seen this many looks ago is probably still there. */
const STILL_THERE = 5;
/** Hardly ever turns from one person to another anymore. */
const CALMEST = 64;

/**
 * Keeps whoever talks in the picture, for everything that a clip shows. There
 * is no plan if that takes more points than a clip can have.
 */
export const planFraming = (
  sights: readonly Sight[],
  crop: Crop,
  speech: Speech,
): FramingPlan | undefined =>
  calmly(sights, (scenes, calm) =>
    planned(
      scenes,
      (people, shot) =>
        runsOf(people, shot, speech, lensFor(crop, { calm }), calm),
      lensFor(crop, { calm }),
      (time, [{ x, y }]): CropKeyframe => ({ time, x, y }),
    ),
  );

/**
 * Gives each panel of the frame to somebody while two people are there, and all
 * of it to whoever is there alone.
 */
export const planSplit = (
  sights: readonly Sight[],
  crop: Crop & {
    /** The shapes of both panels. */
    panels: readonly [number, number];
    /** The one that suits a screen or a game beside somebody. */
    wide?: 0 | 1;
  },
  speech: Speech,
): SplitPlan | undefined =>
  calmly(sights, (scenes, calm) => {
    const whole = lensFor(crop, { calm });
    return planned(
      scenes,
      (people, shot) =>
        shareFrame(people, shot, {
          crops: [
            { ...crop, ratio: crop.panels[0] },
            { ...crop, ratio: crop.panels[1] },
          ],
          wide: crop.wide,
          talks: whoTalks(people, shot.looks, speech, calm),
          calm,
          alone: (people, shot) => runsOf(people, shot, speech, whole, calm),
        }),
      whole,
      (time, parts) => ({ time, parts: parts as SplitKeyframe["parts"] }),
    );
  });

/** One stretch of the source, with who is there in each of its shots. */
type Scene = Pick<Sight, "start" | "end"> & {
  shots: { shot: Shot; people: Person[] }[];
};
/** Hectic videos get a calmer camera until all of it can be stored. */
function calmly<T extends { points: unknown[] }>(
  sights: readonly Sight[],
  plan: (scenes: readonly Scene[], calm: number) => T,
): T | undefined {
  // Who is there does not depend on the camera, and takes long to find out.
  const scenes = sights.map((sight) => ({
    start: sight.start,
    end: sight.end,
    shots: shotsOf(sight).map((shot) => ({
      shot,
      people: worthShowing(shot.looks),
    })),
  }));
  for (let calm = 1; calm <= CALMEST; calm *= 2) {
    const next = plan(scenes, calm);
    if (next.points.length <= MAX_CROP_KEYFRAMES) return next;
  }
}

type Focus = { x: number; y: number; zoom?: number };
function planned<Point>(
  scenes: readonly Scene[],
  viewsOf: (people: readonly Person[], shot: Shot) => View[],
  /** What is shown while there is nobody. */
  empty: Lens,
  toPoint: (time: number, views: Focus[]) => Point,
): Found & { points: Point[] } {
  const path: Step[] = [];
  const found: Found = {
    people: 0,
    switches: 0,
    cuts: 0,
    seconds: 0,
    empty: 0,
    shared: 0,
  };
  let anybody = false;
  for (const [index, scene] of scenes.entries()) {
    found.seconds += scene.end - scene.start;
    for (const [number, { shot, people }] of scene.shots.entries()) {
      if (number) found.cuts++;
      const start = shot.start - (index && !number ? UNSEEN : 0);
      found.people = Math.max(found.people, atOnce(people));
      if (!people.length) {
        found.empty += shot.end - shot.start;
        // The last shot says nothing about where to look in this one.
        moveTo(path, { start, shown: [empty.standing(start)] }, start);
        continue;
      }
      anybody = true;
      const views = viewsOf(people, shot);
      for (const [turn, view] of views.entries()) {
        if (turn) found.switches++;
        if (view.shown.length > 1)
          found.shared += (views[turn + 1]?.start ?? shot.end) - view.start;
        moveTo(path, view, turn ? view.start : start);
      }
    }
  }
  const end = scenes.at(-1)?.end;
  const last = path.at(-1);
  if (!anybody || !last || end === undefined) return { ...found, points: [] };
  if (end > last.time) path.push({ ...last, time: end });
  return {
    ...found,
    points: tidy(path).map(({ time, views }) => toPoint(time, views)),
  };
}

/** Who, or what group of people, has the whole frame from when on. */
function runsOf(
  people: readonly Person[],
  { start, end, looks }: Shot,
  speech: Speech,
  lens: Lens,
  calm: number,
): View[] {
  const groups = people.length > 1 ? groupsOf(people, looks.length) : [];
  if (groups.length && fitTogether(groups, people, lens.size)) {
    const boxes = groups.map((box, index) => ({
      box,
      time: looks[index].time,
    }));
    return [{ start, shown: [lens.follow(boxes)] }];
  }
  const turns: { who: number; start: number }[] = [];
  for (const [index, who] of whoTalks(people, looks, speech, calm).entries()) {
    const last = turns.at(-1);
    if (last?.who === who) continue;
    const time = changeAt(looks[index].time, speech.starts);
    turns.push({
      who,
      start: last ? Math.max(time, last.start + SHORTEST) : start,
    });
  }
  let at = 0;
  return turns
    .filter((turn, index) => !index || turn.start < end - SHORTEST)
    .map(({ who, start }, index, all) => {
      const until = (all[index + 1]?.start ?? Infinity) - JUMP;
      const { seen } = people[who];
      const from = at;
      const faces: [number, Face][] = [];
      for (; at < looks.length && looks[at].time < until; at++) {
        const face = seen.get(at);
        if (face) faces.push([at, face]);
      }
      // Looks without the face say nothing, unless there are no others.
      if (!faces.length)
        faces.push([Math.min(from, looks.length - 1), closest(seen, from)[1]]);
      const boxes = faces.map(([at, box]) => ({ box, time: looks[at].time }));
      return { start, shown: [lens.follow(boxes)] };
    });
}

/** The start of speech that a change to somebody else belongs to, if any. */
function changeAt(time: number, starts: readonly number[]) {
  const [start] = starts
    .filter((start) => start >= time - EARLIER && start <= time + LATER)
    .sort((a, b) => Math.abs(a - time) - Math.abs(b - time));
  return start === undefined ? time : start - LEAD;
}

/** The space that everybody takes who is there, for each look. */
function groupsOf(people: readonly Person[], looks: number): Box[] {
  const lately = people.map(({ seen }) => {
    let last: { face: Face; index: number } | undefined;
    return Array.from({ length: looks }, (_, index) => {
      const face = seen.get(index);
      if (face) last = { face, index };
      return last && index - last.index <= STILL_THERE ? last.face : undefined;
    });
  });
  let box: Box | undefined;
  const boxes = Array.from({ length: looks }, (_, index) => {
    const faces = lately.flatMap((face) => face[index] ?? []);
    if (faces.length) box = boxAround(faces);
    return box;
  });
  const first = boxes.find((found) => found)!;
  return boxes.map((found) => found ?? first);
}

function boxAround(faces: readonly Box[]): Box {
  const x = Math.min(...faces.map((face) => face.x));
  const y = Math.min(...faces.map((face) => face.y));
  return {
    x,
    y,
    width: Math.max(...faces.map((face) => face.x + face.width)) - x,
    height: Math.max(...faces.map((face) => face.y + face.height)) - y,
  };
}

/** Nobody has to be left out if there is room for everybody. */
function fitTogether(
  groups: readonly Box[],
  people: readonly Person[],
  size: Size,
) {
  const face = greatest(people.map(({ width }) => width));
  const fits = groups.filter(
    ({ width, height }) =>
      width + 2 * ROOM * face <= size.width &&
      height + 2 * ROOM * face <= size.height,
  );
  return fits.length >= groups.length * 0.95;
}

/** Leaves out steps that change nothing, and any that came out of order. */
function tidy(path: readonly Step[]): { time: number; views: Focus[] }[] {
  const kept: { time: number; views: Focus[] }[] = [];
  const same = (a: { views: Focus[] }, b: { views: Focus[] }) =>
    a.views.length === b.views.length &&
    a.views.every((view, index) => {
      const other = b.views[index];
      return (
        view.x === other.x && view.y === other.y && view.zoom === other.zoom
      );
    });
  for (const { time, places } of path) {
    const point = {
      time: Math.round(time * 1e4) / 1e4,
      views: places.map(({ lens, ...place }) => ({
        ...lens.focus(place),
        ...(lens.closer !== 1 && { zoom: Math.round(lens.closer * 100) }),
      })),
    };
    const last = kept.at(-1);
    if (last && point.time <= last.time) continue;
    const before = kept.at(-2);
    if (last && before && same(before, last) && same(last, point)) kept.pop();
    kept.push(point);
  }
  return kept;
}
