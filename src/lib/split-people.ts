import { median, type Face, type Person } from "./face-tracks";
import {
  lensFor,
  type Box,
  type Crop,
  type Lens,
  type Shown,
  type View,
} from "./lens";
import { closest, type Shot } from "./shots";
import { PART_ZOOM } from "./split-view";

/** Somebody who turns away for this long has not left, in seconds. */
const TURNED_AWAY = 8;
/** Nor has somebody who cannot be seen right after or before a cut. */
const NEAR_A_CUT = 2;
/** The frame is not divided, or given to one of them, for less than this. */
const CALM_SECONDS = 1.5;

/** How close to look at somebody who has half of the frame. */
type Closeness = {
  /** The height of a face, as a share of that half. */
  face: number;
  /** Pixels of the source that this half needs to look sharp enough. */
  sharp: number;
};
const PERSON: Closeness = { face: 0.3, sharp: 360 };
/** A camera picture is small itself, so that has to be closer, and blurrier. */
const CAMERA: Closeness = { face: 0.42, sharp: 240 };
const LARGEST_FACE = 0.5;
/** Where faces are, from the top: heads need more room than chins. */
const FACE_HEIGHT = 0.46;
/** Each step closer, to keep somebody else out of the picture. */
const CLOSER = 1.06;
/** Shares of a face that may be seen in the other half, and of the time. */
const TOUCHED = 0.15;
const RARELY = 0.1;
/** Enough looks to know where two people are. */
const SAMPLES = 60;

/**
 * The camera picture in a corner of a game, a course or a talk with slides: a
 * small face that stays where it is, close to one side. Shares of the source.
 */
const SMALL = 0.17;
const ASIDE = 0.2;
/** In face widths: how far it moves, and its frame from the middle of it. */
const MOVES = 1.5;
const FRAME = 2;

type Pair = readonly [number, number];
/** The looks from one to before another, and who shares the frame then. */
type Turn = { from: number; to: number; pair?: Pair };
type Options = {
  /** What each part of the frame can show. */
  crops: readonly [Crop, Crop];
  /** The part that suits a screen or a game beside somebody. */
  wide?: 0 | 1;
  calm: number;
  /** Who talks at each look. */
  talks: readonly number[];
  /** What the whole frame shows when it is not divided. */
  alone: (people: readonly Person[], shot: Shot) => View[];
};

/**
 * Divides the frame between two people while both are there. If there are more,
 * it is whoever talks and whoever did before, and nobody changes sides. A small
 * camera picture gets one half, and what it is next to the other one.
 */
export function shareFrame(
  people: readonly Person[],
  shot: Shot,
  options: Options,
): View[] {
  const { alone, talks } = options;
  if (people.length < 2) {
    const shown = besideScreen(people[0], shot, options);
    return shown ? [{ start: shot.start, shown }] : alone(people, shot);
  }
  const { looks } = shot;
  const timeOf = (look: number) =>
    look === 0 ? shot.start : (looks[look]?.time ?? shot.end);
  const views = calmTurns(turnsOf(people, shot, talks), timeOf).map(
    ({ from, to, pair }) => {
      const part = {
        start: timeOf(from),
        end: timeOf(to),
        looks: looks.slice(from, to),
      };
      const inside = people.map((person) => since(person, from));
      const shown =
        pair && closeUps(inside[pair[0]], inside[pair[1]], part, options);
      return { part, inside, shown };
    },
  );
  // People who are too close to tell apart have the frame together.
  if (!views.some(({ shown }) => shown)) return alone(people, shot);
  return views.flatMap(({ part, inside, shown }) => {
    if (shown) return [{ start: part.start, shown }];
    const seen = inside.filter((person) =>
      part.looks.some((_, look) => person.seen.has(look)),
    );
    return alone(seen.length ? seen : inside, part);
  });
}

/** The same person, with looks that are counted from another one on. */
const since = ({ seen, width }: Person, from: number): Person => ({
  width,
  seen: new Map([...seen].map(([look, face]) => [look - from, face])),
});

/** Who shares the frame at each look, if anybody does. */
function turnsOf(
  people: readonly Person[],
  shot: Shot,
  talks: readonly number[],
): Turn[] {
  const there = people.map((person) => presence(person, shot));
  const places = people.map(({ seen }) => usual(seen, ({ x }) => x));
  /** The look at which everybody last talked. */
  const talked = people.map(() => -1);
  const turns: Turn[] = [];
  let pair: Pair | undefined;
  for (const [look, talker] of talks.entries()) {
    talked[talker] = look;
    const here = people.flatMap((_, who) => (there[who][look] ? [who] : []));
    // Nobody can be seen for a moment, so nothing changes either.
    if (here.length) pair = here.length > 1 ? next(look, here) : undefined;
    const turn = turns.at(-1);
    if (turn && turn.pair === pair) turn.to = look + 1;
    else turns.push({ from: look, to: look + 1, pair });
  }
  return turns;

  function next(look: number, here: readonly number[]): Pair {
    const talker = talks[look];
    const stay = (pair ?? []).filter((who) => here.includes(who));
    const talking = here.includes(talker);
    if (pair && stay.length === 2 && (!talking || stay.includes(talker)))
      return pair;
    const soon = (who: number) => {
      const next = talks.indexOf(who, look);
      return next < 0 ? Infinity : next;
    };
    const [first, second] = new Set([
      ...(talking ? [talker] : []),
      ...stay.sort((a, b) => talked[b] - talked[a]),
      ...[...here].sort(
        (a, b) => soon(a) - soon(b) || people[b].width - people[a].width,
      ),
    ]);
    // Whoever stays does so in the same half. Others are where they sit.
    const side = pair?.includes(first)
      ? pair.indexOf(first)
      : pair?.includes(second)
        ? 1 - pair.indexOf(second)
        : Number(places[first] > places[second]);
    return side ? [second, first] : [first, second];
  }
}

/** At which looks somebody is there, even if they cannot be seen. */
function presence({ seen }: Person, { start, end, looks }: Shot): boolean[] {
  const there = looks.map(() => false);
  let last = { time: start, next: 0, allowed: NEAR_A_CUT };
  for (const look of seen.keys()) {
    const { time } = looks[look];
    const stayed = time - last.time <= last.allowed;
    there.fill(true, stayed ? last.next : look, look + 1);
    last = { time, next: look + 1, allowed: TURNED_AWAY };
  }
  return end - last.time <= NEAR_A_CUT ? there.fill(true, last.next) : there;
}

/** Leaves out turns that would be over before anybody has seen them. */
function calmTurns(turns: Turn[], timeOf: (look: number) => number): Turn[] {
  const calm = [...turns];
  for (;;) {
    const short = calm.findIndex(
      ({ from, to }) => timeOf(to) - timeOf(from) < CALM_SECONDS,
    );
    if (short < 0 || calm.length === 1) break;
    const [{ from, to }] = calm.splice(short, 1);
    if (short) calm[short - 1] = { ...calm[short - 1], to };
    else calm[0] = { ...calm[0], from };
  }
  return calm.reduce<Turn[]>((joined, turn) => {
    const last = joined.at(-1);
    if (last && String(last.pair) === String(turn.pair)) last.to = turn.to;
    else joined.push({ ...turn });
    return joined;
  }, []);
}

/** Two people in a half of their own, without a part of the other one. */
function closeUps(
  first: Person,
  second: Person,
  { looks }: Shot,
  { crops, calm }: Options,
): Shown[] | undefined {
  const faces = [first, second].map(({ seen }) => atAll(looks.length, seen));
  const lenses = faces.map((own, side) =>
    closeUp(own, crops[side], { ...PERSON, calm }, faces[1 - side]),
  );
  if (!lenses[0] || !lenses[1]) return;
  return [first, second].map(({ seen }, side) => {
    const boxes = [...seen]
      .filter(([look]) => looks[look])
      .map(([look, box]) => ({ time: looks[look].time, box }));
    return lenses[side]!.follow(
      boxes.length ? boxes : [{ time: looks[0].time, box: faces[side][0] }],
    );
  });
}

/** Where a face is at every look, or was when it could last be seen. */
function atAll(looks: number, seen: ReadonlyMap<number, Face>): Face[] {
  let face = closest(seen, 0)[1];
  return Array.from(
    { length: looks },
    (_, look) => (face = seen.get(look) ?? face),
  );
}

/** Close enough to see a face well, and to leave somebody else out. */
function closeUp(
  own: readonly Face[],
  crop: Crop,
  { face, sharp, calm }: Closeness & { calm: number },
  other?: readonly Face[],
): Lens | undefined {
  const lensAt = (closer: number) =>
    lensFor(crop, {
      calm,
      closer: Math.round(closer * 100) / 100,
      faceHeight: FACE_HEIGHT,
    });
  const { width, height } = lensAt(1).size;
  const tall = median(own.map(({ height }) => height));
  const most = Math.max(
    1,
    Math.min(
      PART_ZOOM.max / 100,
      width / sharp,
      (height * LARGEST_FACE) / tall,
    ),
  );
  let closer = Math.max(1, Math.min(most, (height * face) / tall));
  for (;;) {
    const lens = lensAt(closer);
    if (!other || isAlone(lens, own, other)) return lens;
    if (closer >= most) return;
    closer = Math.min(most, closer * CLOSER);
  }
}

/** Whether a view of one person hardly ever shows the other one's face. */
function isAlone(lens: Lens, own: readonly Face[], other: readonly Face[]) {
  const step = Math.max(1, Math.floor(own.length / SAMPLES));
  const looks = own.flatMap((_, look) => (look % step ? [] : [look]));
  const seen = looks.filter((look) => shows(lens, own[look], other[look]));
  return seen.length <= looks.length * RARELY;
}
function shows({ size, aimedAt }: Lens, own: Box, other: Box) {
  const { x, y } = aimedAt(own);
  const across = (size.width + other.width) / 2;
  const down = (size.height + other.height) / 2;
  return (
    across - Math.abs(other.x + other.width / 2 - x) > other.width * TOUCHED &&
    down - Math.abs(other.y + other.height / 2 - y) > other.height * TOUCHED
  );
}

const usual = (
  seen: ReadonlyMap<number, Face>,
  measure: (face: Face) => number,
) => median([...seen.values()].map(measure));

/** The face in a small camera picture, and the screen that this is a part of. */
function besideScreen(
  { seen }: Person,
  { start, end, looks }: Shot,
  { crops, wide = 1, calm }: Options,
): Shown[] | undefined {
  const { sourceWidth, sourceHeight } = crops[0];
  const width = usual(seen, (face) => face.width);
  const middle = usual(seen, (face) => face.x + face.width / 2);
  const small = usual(seen, ({ height }) => height) < sourceHeight * SMALL;
  const aside = Math.min(middle, sourceWidth - middle) < sourceWidth * ASIDE;
  const faces = [...seen.values()];
  const moves = Math.max(spread(faces, "x"), spread(faces, "y"));
  if (!small || !aside || moves > width * MOVES || end - start < CALM_SECONDS)
    return;
  const face = closeUp(faces, crops[1 - wide], { ...CAMERA, calm })!;
  const screen = lensFor(crops[wide], { calm });
  // The middle of a screen matters most, but nobody has to be there twice.
  const beside = width * FRAME + screen.size.width / 2;
  const x =
    middle < sourceWidth / 2
      ? Math.max(sourceWidth / 2, middle + beside)
      : Math.min(sourceWidth / 2, middle - beside);
  const shown = [
    face.follow(
      [...seen].map(([look, box]) => ({ time: looks[look].time, box })),
    ),
    screen.standing(start, { x, y: sourceHeight / 2 }),
  ];
  return wide ? shown : shown.reverse();
}
/** How far apart faces are, without a few that were somewhere else. */
function spread(faces: readonly Face[], axis: "x" | "y") {
  const places = faces.map((face) => face[axis]).sort((a, b) => a - b);
  const few = Math.floor(places.length * 0.05);
  return places[places.length - 1 - few] - places[few];
}
