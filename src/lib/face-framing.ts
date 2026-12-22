import { cameraPath, type Aim } from "./camera-path";
import { MAX_CROP_KEYFRAMES } from "./crop-motion";
import {
  followFaces,
  greatest,
  type Face,
  type Look,
  type Person,
} from "./face-tracks";
import { frameRect } from "./framing";
import { whoTalks, type Speech } from "./speaker-framing";
import type { CropKeyframe } from "./types";

/** What there is to see in one stretch of the source. */
export type Sight = {
  start: number;
  end: number;
  looks: readonly Look[];
  /** When the camera changes: the first picture of each new shot. */
  cuts: readonly number[];
};
/** The part of the source that a clip can show at once. */
export type Crop = {
  sourceWidth: number;
  sourceHeight: number;
  /** Width by height of what shows it. */
  ratio: number;
  /** 1 shows as much of the source as fits. */
  zoom?: number;
  /** Where to look when there is nobody, in percent. */
  rest: { x: number; y: number };
};
export type FramingPlan = {
  /** Where to look when; empty if there is nobody to look at. */
  points: CropKeyframe[];
  /** The most people that were to be seen at once. */
  people: number;
  /** How often it changes from one person to another, without a camera cut. */
  switches: number;
  cuts: number;
  /** Seconds, and how many of them show nobody. */
  seconds: number;
  empty: number;
};

/** Faces are a little above the middle of a picture. */
const FACE_HEIGHT = 0.4;
/** Smaller faces than this share of the biggest belong to bystanders. */
const BYSTANDER = 0.45;
/** Somebody has to be there for this share of a shot, or this many seconds. */
const PRESENT_SHARE = 0.2;
const PRESENT_SECONDS = 2;
/** People fit into one picture with this much room around, in face widths. */
const ROOM = 0.4;
/** Somebody else is shown just before they begin to speak. */
const LEAD = 0.1;
const EARLIER = 0.8;
const LATER = 0.6;
/** Between the last point of one shot and the first of the next, in seconds. */
const JUMP = 0.0002;
/** Nobody is shown for a shorter time, in seconds. */
const SHORTEST = 0.4;
/** Between two parts of a clip nobody sees the camera move, in seconds. */
const UNSEEN = 0.5;
/** Somebody who was seen this many looks ago is probably still there. */
const STILL_THERE = 5;
/** Hardly ever turns from one person to another anymore. */
const CALMEST = 64;

type Shot = { start: number; end: number; looks: readonly Look[] };
type Size = { width: number; height: number };
type Box = Size & { x: number; y: number };

/**
 * Keeps whoever talks in the picture, for everything that a clip shows. There
 * is no plan if that takes more points than a clip can have.
 */
export function planFraming(
  sights: readonly Sight[],
  crop: Crop,
  speech: Speech,
): FramingPlan | undefined {
  // Hectic videos get a calmer camera until all of it can be stored.
  for (let calm = 1; calm <= CALMEST; calm *= 2) {
    const plan = plannedWith(sights, crop, speech, calm);
    if (plan.points.length <= MAX_CROP_KEYFRAMES) return plan;
  }
}

function plannedWith(
  sights: readonly Sight[],
  crop: Crop,
  speech: Speech,
  calm: number,
): FramingPlan {
  const { sw, sh } = cropAt(crop, crop.rest);
  const sizes = {
    size: { width: sw, height: sh },
    all: { width: crop.sourceWidth, height: crop.sourceHeight },
  };
  const path: Aim[] = [];
  const plan = { people: 0, switches: 0, cuts: 0, seconds: 0, empty: 0 };
  const moveTo = (
    [first, ...others]: readonly Aim[],
    start: number,
    reach = { x: 0, y: 0 },
  ) => {
    const last = path.at(-1);
    if (!last) {
      path.push(first, ...others);
      return;
    }
    // Something else changed if a face stays about where it was.
    const stays =
      others.every(({ x, y }) => x === first.x && y === first.y) &&
      Math.abs(last.x - first.x) <= reach.x / 2 &&
      Math.abs(last.y - first.y) <= reach.y / 2;
    const place = stays ? { x: last.x, y: last.y } : { x: first.x, y: first.y };
    if (start - 2 * JUMP > last.time)
      path.push({ ...last, time: start - 2 * JUMP });
    path.push({ ...place, time: start - JUMP });
    for (const aim of [first, ...others])
      if (aim.time > start) path.push(stays ? { ...aim, ...place } : aim);
  };
  let anybody = false;
  for (const [index, sight] of sights.entries()) {
    plan.seconds += sight.end - sight.start;
    for (const [number, shot] of shotsOf(sight).entries()) {
      if (number) plan.cuts++;
      const start = shot.start - (index && !number ? UNSEEN : 0);
      const people = worthShowing(shot.looks);
      plan.people = Math.max(plan.people, atOnce(people));
      if (!people.length) {
        plan.empty += shot.end - shot.start;
        // The last shot says nothing about where to look in this one.
        moveTo([{ ...middle(crop, crop.rest), time: start }], start);
        continue;
      }
      anybody = true;
      for (const [turn, run] of runsOf(
        people,
        shot,
        speech,
        sizes,
        calm,
      ).entries()) {
        if (turn) plan.switches++;
        const aims = cameraPath(run.aims, run.reach);
        moveTo(aims, turn ? run.start : start, run.reach);
      }
    }
  }
  const end = sights.at(-1)?.end;
  const last = path.at(-1);
  if (!anybody || !last || end === undefined) return { ...plan, points: [] };
  if (end > last.time) path.push({ ...last, time: end });
  return { ...plan, points: tidy(path.map((aim) => toPoint(aim, crop))) };
}

const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(high, value));

function shotsOf({ start, end, looks, cuts }: Sight): Shot[] {
  const edges = [start, ...cuts.filter((cut) => cut > start && cut < end), end];
  let at = 0;
  return edges.slice(1).map((to, index) => {
    const from = at;
    if (to === end) at = looks.length;
    while (at < looks.length && looks[at].time < to - JUMP) at++;
    return { start: edges[index], end: to, looks: looks.slice(from, at) };
  });
}

/** Leaves out bystanders, and faces that are only there for a moment. */
function worthShowing(looks: readonly Look[]): Person[] {
  const people = followFaces(looks);
  const times = looks.map(({ time }) => time);
  const each = times.length > 1 ? (times.at(-1)! - times[0]) / times.length : 1;
  const enough = Math.min(looks.length * PRESENT_SHARE, PRESENT_SECONDS / each);
  const there = people.filter(({ seen }) => seen.size >= enough);
  const biggest = greatest(there.map(({ width }) => width));
  return there.filter(({ width }) => width >= biggest * BYSTANDER);
}

/** Somebody who leaves and comes back elsewhere does not count twice. */
function atOnce(people: readonly Person[]) {
  const counts = new Map<number, number>();
  for (const { seen } of people)
    for (const look of seen.keys())
      counts.set(look, (counts.get(look) ?? 0) + 1);
  return Math.max(0, greatest([...counts.values()]));
}

type Run = { start: number; aims: Aim[]; reach: { x: number; y: number } };

/** Who, or what group of people, is shown from when on. */
function runsOf(
  people: readonly Person[],
  { start, end, looks }: Shot,
  speech: Speech,
  { size, all }: { size: Size; all: Size },
  calm: number,
): Run[] {
  const aimed = (box: Box, time: number): Aim => ({
    time,
    // A crop ends where the picture does.
    x: between(
      size.width / 2,
      box.x + box.width / 2,
      all.width - size.width / 2,
    ),
    y: between(
      size.height / 2,
      box.y + box.height / 2 + size.height * (0.5 - FACE_HEIGHT),
      all.height - size.height / 2,
    ),
  });
  // A face stays in the picture with some room around, wherever it goes.
  const spare = (room: number, face: number) =>
    Math.max(room * 0.02, Math.min(room * 0.14, (room - face * 1.3) / 2));
  const reachFor = (boxes: readonly Box[]) => {
    const widest = greatest(boxes.map(({ width }) => width));
    const tallest = greatest(boxes.map(({ height }) => height));
    return {
      x: spare(size.width, widest) * Math.min(2, calm),
      y: spare(size.height, tallest) * Math.min(2, calm),
    };
  };
  const groups = people.length > 1 ? groupsOf(people, looks.length) : [];
  if (groups.length && fitTogether(groups, people, size)) {
    const aims = groups.map((box, index) => aimed(box, looks[index].time));
    return [{ start, aims, reach: reachFor(groups) }];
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
      if (!faces.length) faces.push(closest(seen, from));
      return {
        start,
        aims: faces.map(([at, face]) => aimed(face, looks[at].time)),
        reach: reachFor(faces.map(([, face]) => face)),
      };
    });
}

/** The start of speech that a change to somebody else belongs to, if any. */
function changeAt(time: number, starts: readonly number[]) {
  const [start] = starts
    .filter((start) => start >= time - EARLIER && start <= time + LATER)
    .sort((a, b) => Math.abs(a - time) - Math.abs(b - time));
  return start === undefined ? time : start - LEAD;
}

function closest(seen: ReadonlyMap<number, Face>, index: number) {
  return [...seen].reduce((best, entry) =>
    Math.abs(entry[0] - index) < Math.abs(best[0] - index) ? entry : best,
  );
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

function cropAt(
  { sourceWidth, sourceHeight, ratio, zoom }: Crop,
  focus: { x: number; y: number },
) {
  return frameRect(
    sourceWidth,
    sourceHeight,
    ratio * 1000,
    1000,
    "fill",
    focus.x,
    focus.y,
    zoom,
  );
}
function middle(crop: Crop, focus: { x: number; y: number }) {
  const { sx, sy, sw, sh } = cropAt(crop, focus);
  return { x: sx + sw / 2, y: sy + sh / 2 };
}

/** Focus points say how far a crop is on its way, from 0 to 100 percent. */
function toPoint({ time, x, y }: Aim, crop: Crop): CropKeyframe {
  const { sw, sh } = cropAt(crop, crop.rest);
  const share = (at: number, part: number, all: number, rest: number) => {
    const way = all - part;
    if (way < 0.5) return rest;
    const percent = ((at - part / 2) / way) * 100;
    return Math.round(Math.max(0, Math.min(100, percent)) * 100) / 100;
  };
  return {
    time: Math.round(time * 1e4) / 1e4,
    x: share(x, sw, crop.sourceWidth, crop.rest.x),
    y: share(y, sh, crop.sourceHeight, crop.rest.y),
  };
}

/** Leaves out points that change nothing, and any that came out of order. */
function tidy(points: readonly CropKeyframe[]): CropKeyframe[] {
  const kept: CropKeyframe[] = [];
  const same = (a: CropKeyframe, b: CropKeyframe) => a.x === b.x && a.y === b.y;
  for (const point of points) {
    const last = kept.at(-1);
    if (last && point.time <= last.time) continue;
    const before = kept.at(-2);
    if (last && before && same(before, last) && same(last, point)) kept.pop();
    kept.push(point);
  }
  return kept;
}
