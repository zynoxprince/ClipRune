import { bestPath } from "./best-path";
import { COLUMNS, ROWS } from "./screen-changes";
import { createWindow, newsOn, type Changes } from "./screen-news";
import { hasteOf, inTurns, lastingOf, toSpeech } from "./view-timing";

/** A part of a picture, in shares of it. */
export type Part = { x: number; y: number; width: number; height: number };
type Size = Pick<Part, "width" | "height">;
/** How a screen is seen while nothing calls for a closer look. */
export type Stage = {
  /** What is seen of it as usual. */
  usual: Part;
  /**
   * The most that its view has room for. More than 1 is room around all of it,
   * which closer looks fill first.
   */
  most: Size;
  /** What a camera covers of that view, in shares of the view. */
  covered?: Part;
  /** Where words are in front of it, also in shares of the view. */
  words?: Part;
  /** So many times closer it still looks sharp, 1 or more. */
  closest: number;
};
/** One moment of a finished clip. */
export type ScreenMoment = {
  time: number;
  /** Fields of the screen that are different from the moment before. */
  changed: readonly number[];
  /** Somebody talks into the camera. */
  talks: boolean;
};
/** What is seen from some moment on. A closer look at the screen has a part. */
export type ScreenView = { time: number } & (
  | { show: "both" }
  | { show: "camera" }
  | { show: "closer"; part: Part }
  /** Without the camera that would cover something. */
  | { show: "screen"; part?: Part }
);

/**
 * What it costs to change the view, in what a good one gains in a second. Only
 * a face, for a moment, would look like a mistake.
 */
const SWITCH = 1.4;
const TO_A_FACE = 2.2;
/** What it costs to leave a view right away, and when it costs nothing more. */
const HASTE = { cost: 2.5, seconds: 3 };
/** What a face alone gains each second in which nothing else happens. */
const FACE = 0.7;
/** A screen can be read for this long before anything else is shown: */
const READ = { least: 1.5, most: 4 };
/** the longest if this share of it is new, like with another slide. */
const NEW = 0.3;
/** It is back before the next thing happens, in seconds. */
const BACK = 0.6;
/** What happens is seen from before it begins until a while after it. */
const BEFORE = 0.7;
const AFTER = 1.2;
/** Somebody alone, and all of it again in between, in seconds. */
const ALONE = { usual: 12, between: 4 };
/** So much of what happens has to be in a closer look. */
const NEARLY_ALL = 0.9;
/** What it costs each second to miss what happens, or to show only a face. */
const MISSED = 4;
const HIDDEN = 8;
/** Less than this many fields are not much to miss, like a pointer far away. */
const MUCH = 8;
/** Less than that is gone behind captions, which come and go. */
const UNREAD = 2.5;
/** They may hide this share of what happens in a closer look. */
const HARDLY_ANY = 0.2;
/** What it costs to stay close to something that is over, or to go elsewhere, */
const OVER = 0.3;
const ELSEWHERE = 0.4;
/** and to go without the camera. */
const FACELESS = 0.3;
/** Closer looks to choose from, and the least that is worth it. */
const ZOOMS = [1.4, 1.9, 2.4];
const LEAST_ZOOM = 1.25;
/** A view that leaves something out can also just look at another part. */
const leastOf = ({ width, height }: Size) =>
  Math.min(width, height) < 0.99 ? 1 : LEAST_ZOOM;
/** What is seen of a screen from so many times closer. */
const sizeAt = ({ most }: Pick<Stage, "most">, zoom: number): Size => ({
  width: Math.min(1, most.width / zoom),
  height: Math.min(1, most.height / zoom),
});
/** How many times closer a part of the screen is than the most of it. */
export const zoomOn = (part: Size, { most }: Pick<Stage, "most">) =>
  Math.min(most.width / part.width, most.height / part.height);
/** Something in shares of the view, as shares of the part that is in it. */
function onPart(place: Part, part: Size, stage: Stage): Part {
  const zoom = zoomOn(part, stage);
  // There can be room around a part. It is always in the middle then.
  const width = (part.width * zoom) / stage.most.width;
  const height = (part.height * zoom) / stage.most.height;
  return {
    x: (place.x - (1 - width) / 2) / width,
    y: (place.y - (1 - height) / 2) / height,
    width: place.width / width,
    height: place.height / height,
  };
}
/** Room around what happens, in shares of the screen. */
const ROOM = 0.06;
/** Closer looks that differ by less than this are the same. */
const ALIKE = 0.05;

/**
 * Decides what a clip with a screen and a camera shows when: a closer look
 * where something happens in one place, the face alone while the screen stands
 * still, and both otherwise.
 */
export function directScreen(
  moments: readonly ScreenMoment[],
  stage: Stage,
  /** When somebody begins to speak. */
  starts: readonly number[] = [],
  /** More than 1 changes less often. */
  calm = 1,
): ScreenView[] {
  if (!moments.length) return [];
  const { changes, news } = newsOn(moments);
  const lasting = lastingOf(moments);
  const alone = inTurns(moments, aloneAt(moments, changes), {
    ...ALONE,
    usual: calm * ALONE.usual,
  });
  const choices: Choice[] = [
    { show: "both", part: stage.usual, worth: 0 },
    { show: "camera" },
    ...closerLooks(stage),
    ...withoutCamera(stage),
  ];
  const eye = createEye(moments, news);
  const areas = choices.map((choice) => areasOf(choice, stage));
  /** What it is worth to see something for a second. */
  const worthAt = (moment: number, index: number) => {
    const choice = choices[index];
    if (choice.show === "camera") return alone[moment] ? FACE : -HIDDEN;
    const now = eye.lookAt(moment);
    const { seen, hidden, veiled } = areas[index];
    const share = eye.shareIn(seen) - eye.shareIn(hidden);
    const all = share >= NEARLY_ALL;
    if (!now) {
      if (choice.show === "both") return 0;
      if (!all) return -ELSEWHERE;
      // From as far as usual, one part is as good as another.
      return choice.worth ? -OVER : 0;
    }
    const missed = all ? 0 : MISSED * (1 - share);
    const lost = missed + UNREAD * eye.shareIn(veiled);
    return (all ? choice.worth : 0) - lost * Math.min(1, now / MUCH);
  };
  const path = bestPath(
    choices.length,
    moments.length,
    (moment, choice) => lasting[moment] * worthAt(moment, choice),
    (_, choice) =>
      calm * (choices[choice].show === "camera" ? TO_A_FACE : SWITCH),
    hasteOf(moments, HASTE),
  );
  const views: ScreenView[] = [];
  for (let first = 0; first < path.length;) {
    let next = first + 1;
    while (path[next] === path[first]) next++;
    const { time } = moments[first];
    const view = viewOf(choices[path[first]], news.slice(first, next), stage);
    if (!views.length || !alike(views.at(-1)!, view))
      views.push({ ...view, time });
    first = next;
  }
  return toSpeech(views, starts, ({ show }) => show === "camera");
}

/** Seconds that are only a matter of how numbers are rounded. */
const ROUNDING = 1e-6;
/** When a face can have all of the frame without anybody missing something. */
function aloneAt(
  moments: readonly ScreenMoment[],
  changes: Changes,
): boolean[] {
  const isNew = (count: number) => Math.min(1, count / (NEW * COLUMNS * ROWS));
  let until = isLost(moments, changes, isNew)
    ? moments[0].time + READ.most
    : -Infinity;
  const read = moments.map(({ time, talks }, moment) => {
    const { length } = changes[moment];
    const seconds = READ.least + (READ.most - READ.least) * isNew(length);
    if (length) until = Math.max(until, time + seconds);
    return talks && time >= until - ROUNDING;
  });
  let next = Infinity;
  for (let moment = moments.length - 1; moment >= 0; moment--) {
    const { time } = moments[moment];
    if (changes[moment].length) next = time;
    if (next - time < BACK + ROUNDING) read[moment] = false;
  }
  return read;
}

/** A transition to something else is over after this time, in seconds. */
const TRANSITION = 1;
/**
 * Whether nobody sees what is on the screen at first unless that is shown right
 * away: it never changes, or something else takes its place. Otherwise it is
 * still there when something happens.
 */
function isLost(
  moments: readonly ScreenMoment[],
  changes: Changes,
  isNew: (count: number) => number,
): boolean {
  const first = changes.findIndex(({ length }) => length);
  if (first < 0) return true;
  const end = moments[first].time + TRANSITION;
  return changes.some(
    ({ length }, moment) =>
      moment >= first && moments[moment].time <= end && isNew(length) === 1,
  );
}

/** Something that can be seen: all of it, or a part of the screen. */
type Choice =
  | { show: "camera" }
  | { show: "both" | "closer" | "screen"; part: Part; worth: number };

/** How close a look at the screen can be, and what it is worth a second. */
function closerSizes(stage: Stage): (Size & { worth: number })[] {
  const { most, closest } = stage;
  const least = leastOf(most);
  const zooms = new Set(
    [...(least < LEAST_ZOOM ? [least] : []), ...ZOOMS, closest].map((zoom) =>
      Math.min(zoom, closest),
    ),
  );
  return [...zooms]
    .filter((zoom) => zoom >= least)
    .map((zoom) => ({
      ...sizeAt(stage, zoom),
      // The closer it is, the better everybody can read it.
      worth: zoom > 1 ? 0.35 + 0.45 * Math.log2(zoom) : 0,
    }));
}
/** Closer looks at every part of a screen, a quarter of their size apart. */
function closerLooks(stage: Stage): Choice[] {
  const places = (size: number) => {
    const steps = Math.ceil((1 - size) / (size / 4) - 1e-6);
    return Array.from({ length: steps + 1 }, (_, step) =>
      steps ? ((1 - size) * step) / steps : 0,
    );
  };
  return closerSizes(stage).flatMap(({ width, height, worth }) =>
    places(height).flatMap((y) =>
      places(width).map((x) => ({
        show: "closer" as const,
        part: { x, y, width, height },
        worth,
      })),
    ),
  );
}
/**
 * What is in the same corner of the screen as the camera is always behind it,
 * however close the look is. There is no other place for that.
 */
function withoutCamera(stage: Stage): Choice[] {
  const { usual, covered } = stage;
  if (!covered) return [];
  const isRight = covered.x + covered.width / 2 > 0.5;
  const isBelow = covered.y + covered.height / 2 > 0.5;
  return [{ ...usual, worth: 0 }, ...closerSizes(stage)].map(
    ({ width, height, worth }) => ({
      show: "screen",
      part: {
        x: isRight ? 1 - width : 0,
        y: isBelow ? 1 - height : 0,
        width,
        height,
      },
      worth: worth - FACELESS,
    }),
  );
}

/** What is really seen, once it is clear for how long. */
function viewOf(
  choice: Choice,
  changes: Changes,
  stage: Stage,
): WithoutTime<ScreenView> {
  if (choice.show === "camera" || choice.show === "both")
    return { show: choice.show };
  const isAlone = choice.show === "screen";
  const part =
    partAround(changes, choice.part, {
      ...stage,
      covered: isAlone ? undefined : stage.covered,
    }) ??
    // Without room around it, it is still better than something small.
    choice.part;
  if (isSamePart(part, stage.usual))
    return { show: isAlone ? "screen" : "both" };
  return { show: choice.show, part };
}
type WithoutTime<View> = View extends unknown ? Omit<View, "time"> : never;

/**
 * Tells how much happens around a moment, and which share of it is seen. While
 * nothing does, it is about what happened last.
 */
function createEye(moments: readonly ScreenMoment[], changes: Changes) {
  const around = createWindow(moments, changes, AFTER, BEFORE);
  /** The sum of all counts above and to the left of each corner of a field. */
  const sums = new Uint32Array((COLUMNS + 1) * (ROWS + 1));
  let [at, now] = [-1, 0];
  const sumIn = ({ left, right, top, bottom }: Area) =>
    sums[bottom + right] -
    sums[top + right] -
    sums[bottom + left] +
    sums[top + left];
  return {
    /** How often something changes there. */
    lookAt(moment: number): number {
      if (moment === at) return now;
      const { counts, total } = around((at = moment));
      now = total;
      if (!now) return 0;
      for (let row = 0; row < ROWS; row++)
        for (let column = 0, line = 0; column < COLUMNS; column++) {
          line += counts[row * COLUMNS + column];
          const below = (row + 1) * (COLUMNS + 1) + column + 1;
          sums[below] = sums[below - COLUMNS - 1] + line;
        }
      return now;
    },
    shareIn(area: Area): number {
      const all = sums[sums.length - 1];
      return all ? sumIn(area) / all : 0;
    },
  };
}
/** Fields next to each other, by the corners in a list of all corners. */
type Area = { left: number; right: number; top: number; bottom: number };
/** What is seen, and what of it is behind the camera and behind words. */
type Areas = { seen: Area; hidden: Area; veiled: Area };
function areasOf(choice: Choice, stage: Stage): Areas {
  if (choice.show === "camera")
    return { seen: NOTHING, hidden: NOTHING, veiled: NOTHING };
  const { show, part } = choice;
  const covered = show === "screen" ? undefined : stage.covered;
  return {
    seen: areaOf(part),
    hidden: behind(covered, part, stage),
    veiled: behind(stage.words, part, stage),
  };
}
const NOTHING: Area = { left: 0, right: 0, top: 0, bottom: 0 };
/** What of a part is behind something in front of the view. */
const behind = (cover: Part | undefined, part: Part, stage: Stage): Area =>
  cover
    ? areaOf(overlap(part, within(part, onPart(cover, part, stage))))
    : NOTHING;
/** What is in two parts. It has no size if that is nothing. */
function overlap(a: Part, b: Part): Part {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [right, bottom] = [
    Math.min(a.x + a.width, b.x + b.width),
    Math.min(a.y + a.height, b.y + b.height),
  ];
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
}
/** A field is in a part if its middle is. */
function areaOf({ x, y, width, height }: Part): Area {
  const edge = (share: number, fields: number) =>
    Math.max(0, Math.min(fields, Math.ceil(share * fields - 0.5)));
  return {
    left: edge(x, COLUMNS),
    right: edge(x + width, COLUMNS),
    top: edge(y, ROWS) * (COLUMNS + 1),
    bottom: edge(y + height, ROWS) * (COLUMNS + 1),
  };
}
function sumOf(counts: Uint32Array, { left, right, top, bottom }: Area) {
  let sum = 0;
  for (let row = top; row < bottom; row += COLUMNS + 1)
    for (let column = left; column < right; column++)
      sum += counts[(row / (COLUMNS + 1)) * COLUMNS + column];
  return sum;
}
/** A part of a part. */
const within = (all: Part, part: Part): Part => ({
  x: all.x + part.x * all.width,
  y: all.y + part.y * all.height,
  width: part.width * all.width,
  height: part.height * all.height,
});

/** The closest look at whatever changed in a part of the screen, if any. */
function partAround(
  changes: Changes,
  chosen: Part,
  stage: Stage,
): Part | undefined {
  const { most, covered, words, closest } = stage;
  const happens = new Uint32Array(COLUMNS * ROWS);
  for (const fields of changes) for (const field of fields) happens[field]++;
  let [left, right, top, bottom] = [1, 0, 1, 0];
  const isIn = (from: number, to: number, start: number, size: number) => {
    const middle = (from + to) / 2;
    return middle >= start - ROOM && middle <= start + size + ROOM;
  };
  happens.forEach((count, field) => {
    if (!count) return;
    const x = (field % COLUMNS) / COLUMNS;
    const y = Math.floor(field / COLUMNS) / ROWS;
    const [toX, toY] = [x + 1 / COLUMNS, y + 1 / ROWS];
    // Not what is elsewhere, like a pointer that comes from far away.
    const isHere =
      isIn(x, toX, chosen.x, chosen.width) &&
      isIn(y, toY, chosen.y, chosen.height);
    if (!isHere) return void (happens[field] = 0);
    [left, right] = [Math.min(left, x), Math.max(right, toX)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, toY)];
  });
  if (left >= right) return;
  const least = leastOf(most);
  /** Puts the middle of what happens into the middle of what is free. */
  const place = (middle: number, size: number, start: number, share: number) =>
    Math.max(0, Math.min(1 - size, middle - (start + share / 2) * size));
  const partAt = (zoom: number, free: Part): Part => {
    const size = sizeAt(stage, zoom);
    const { x, y, width, height } = onPart(free, size, stage);
    return {
      ...size,
      x: place((left + right) / 2, size.width, x, width),
      y: place((top + bottom) / 2, size.height, y, height),
    };
  };
  /** The closest look at all of it from where nothing is in front of it. */
  const lookBeside = (
    parts: readonly Part[],
    isClear: (part: Part) => boolean,
  ) => {
    const [best] = parts
      .flatMap((free) => {
        /** The closest look that has so much room around it. */
        const zoomWith = (room: number) =>
          Math.min(
            closest,
            (most.width * free.width) / (right - left + 2 * room),
            (most.height * free.height) / (bottom - top + 2 * room),
          );
        if (zoomWith(0) < least) return [];
        // There can be less room, but not so that something is left out.
        let zoom = Math.max(zoomWith(ROOM), least);
        // At the edge of a screen, nothing gets out from behind something
        // else, except by taking a step back.
        while (!isClear(partAt(zoom, free))) {
          if (zoom === least) return [];
          zoom = Math.max(least, zoom * STEP_BACK);
        }
        return [{ zoom, free }];
      })
      .sort((a, b) => b.zoom - a.zoom);
    return best && partAt(best.zoom, best.free);
  };
  const all = happens.reduce((sum, count) => sum + count);
  const isBehind = (cover: Part | undefined, part: Part) =>
    sumOf(happens, behind(cover, part, stage)) / all;
  const isSeen = (part: Part) => !isBehind(covered, part);
  const isReadable = (part: Part) => isBehind(words, part) <= HARDLY_ANY;
  const closestLook = lookBeside(besideOf(covered), isSeen);
  if (closestLook && isReadable(closestLook)) return closestLook;
  const clearLook = lookBeside(
    [covered, words].flatMap(besideOf),
    (part) => isSeen(part) && isReadable(part),
  );
  return clearLook ?? closestLook;
}
const STEP_BACK = 0.97;
/** The largest parts of a view that something in front of it leaves free. */
function besideOf(cover: Part | undefined): Part[] {
  const all = { x: 0, y: 0, width: 1, height: 1 };
  if (!cover) return [all];
  const { x, y, width, height } = cover;
  return [
    { ...all, width: x },
    { ...all, height: y },
    { ...all, x: x + width, width: 1 - x - width },
    { ...all, y: y + height, height: 1 - y - height },
  ];
}

function alike(
  a: WithoutTime<ScreenView>,
  b: WithoutTime<ScreenView>,
): boolean {
  if (a.show !== b.show) return false;
  const [first, second] = [a, b].map((view) =>
    "part" in view ? view.part : undefined,
  );
  return first && second ? isSamePart(first, second) : first === second;
}
const isSamePart = (a: Part, b: Part) =>
  (["x", "y", "width", "height"] as const).every(
    (key) => Math.abs(a[key] - b[key]) < ALIKE,
  );
