import { captionSpan } from "./caption-render";
import { translationsOf, withTextsFrom } from "./clip-languages";
import {
  heardIn,
  outputClock,
  outputDuration,
  sourceClock,
  speedOf,
  type ClipRange,
} from "./cuts";
import { placeCutaways, secondsOnScreen, startAt } from "./cutaways";
import { headlineSpan, spanAround, type Span } from "./overlay-render";
import { isSticker, TEXT_LINE } from "./text-render";
import { letterSize } from "./text-sizes";
import { ASPECTS, type Clip, type Project, type TextOverlay } from "./types";

type Range = { start: number; end: number };

/** Of letters, in percent of the frame's width. Emoji can be bigger. */
export const TEXT_SIZE = { min: 2.5, max: 20, sticker: 70 } as const;
export const largestSize = (text: string) =>
  isSticker(text) ? TEXT_SIZE.sticker : TEXT_SIZE.max;
/** Anything shorter is gone before it is read. */
export const SHORTEST_TEXT = 0.5;
/** What somebody sees until they write something else. */
export const NEW_TEXT = "Your text";
export const STICKERS = [
  ...["🔥", "😂", "😱", "🤯", "👀", "❤️"],
  ...["👇", "👉", "✅", "❌", "💡", "💯"],
] as const;

type Look = Pick<
  TextOverlay,
  "style" | "color" | "font" | "angle" | "animation"
>;
/** Whole looks, since not everybody wants to choose each part of one. */
export const TEXT_LOOKS: readonly { id: string; name: string; look: Look }[] = [
  {
    id: "note",
    name: "Note",
    look: { style: "box", color: "#ffffff", animation: "pop" },
  },
  {
    id: "highlight",
    name: "Highlight",
    look: { style: "box", color: "accent", animation: "pop" },
  },
  {
    id: "typed",
    name: "Typed",
    look: { style: "box", color: "#12180f", animation: "type" },
  },
  {
    id: "loud",
    name: "Loud",
    look: {
      style: "outline",
      color: "#ffffff",
      font: "anton",
      animation: "pop",
    },
  },
  {
    id: "marker",
    name: "Marker",
    look: {
      style: "outline",
      color: "#ffd166",
      font: "marker",
      angle: -5,
      animation: "pop",
    },
  },
  {
    id: "elegant",
    name: "Elegant",
    look: {
      style: "shadow",
      color: "#ffffff",
      font: "playfair",
      animation: "fade",
    },
  },
];
/** Everything that a look decides, so that nothing of the last one is left. */
export const withLook = (item: TextOverlay, look: Look): TextOverlay => ({
  ...item,
  font: undefined,
  angle: undefined,
  ...look,
});
/** The look that a text has, unless somebody has changed a part of it. */
export const lookOf = (item: TextOverlay) =>
  TEXT_LOOKS.find(({ look }) => {
    const { style, color, font, angle = 0, animation } = look;
    return (
      item.style === style &&
      item.color === color &&
      item.font === font &&
      (item.angle ?? 0) === angle &&
      (item.animation ?? "none") === animation
    );
  });

/** In the order in which they are seen, or nothing instead of an empty list. */
export const sortTexts = (items: readonly TextOverlay[]) =>
  items.length ? [...items].sort((a, b) => a.start - b.start) : undefined;
/** The texts of a clip that somebody gets to see. */
export const visibleTexts = (
  clip: ClipRange & Pick<Clip, "texts">,
): TextOverlay[] => (clip.texts ?? []).filter(heardIn(clip));

/** The part of a text that somebody gets to see. */
export const seenIn = (item: Range, clip: Range): Range => ({
  start: Math.max(item.start, clip.start),
  end: Math.min(item.end, clip.end),
});
/** Whether a text is there from the first moment of a clip to its last. */
export const isWhole = (item: Range, clip: Range) =>
  item.start <= clip.start && item.end >= clip.end;
/** Sliders move in tenths of a second, so an edge can be missed by that much. */
const AT_EDGE = 0.15;
const near = (a: number, b: number) => Math.abs(a - b) < AT_EDGE;
/** Whether a text is there until its clip is over. */
export const closes = (item: Range, clip: Range) =>
  item.end >= clip.end || near(item.end, clip.end);

/**
 * Where texts are once the edges of their clip have moved. One that is there
 * for the whole clip stays so, and one that opens or closes it goes on doing
 * that. All others belong to what happens in the source.
 */
export function followEdges(
  texts: TextOverlay[] | undefined,
  before: ClipRange,
  after: ClipRange,
): TextOverlay[] | undefined {
  const opening = after.start !== before.start;
  const closing = after.end !== before.end;
  if (!texts || !(opening || closing)) return texts;
  const at = sourceClock(after);
  const total = outputDuration(after);
  return texts.map((item) => {
    if (isWhole(item, before))
      return { ...item, start: after.start, end: after.end };
    const seconds = secondsOnScreen(before, item);
    if (opening && near(item.start, before.start))
      return { ...item, start: after.start, end: at(Math.min(total, seconds)) };
    if (closing && near(item.end, before.end))
      return {
        ...item,
        start: at(Math.max(0, total - seconds)),
        end: after.end,
      };
    return item;
  });
}

/** A text that is dragged on the timeline, by itself or by one of its edges. */
export function dragText(
  item: Range,
  part: "start" | "end" | "whole",
  to: number,
  clip: ClipRange,
): Range {
  const seen = seenIn(item, clip);
  const size = seen.end - seen.start;
  const least = Math.min(size, SHORTEST_TEXT * speedOf(clip));
  const between = (lowest: number, value: number, highest: number) =>
    Math.max(lowest, Math.min(value, highest));
  if (part === "start")
    return {
      start: between(clip.start, to, seen.end - least),
      end: item.end,
    };
  if (part === "end")
    return {
      start: item.start,
      end: between(seen.start + least, to, clip.end),
    };
  const start = between(clip.start, to, clip.end - size);
  return { start, end: start + size };
}

/** The first moment of a clip at which a text can be seen, if not now. */
export function momentOfText(
  item: Range,
  time: number,
  clip: ClipRange,
): number {
  if (time >= item.start && time < item.end) return time;
  const start = Math.max(item.start, clip.start);
  return sourceClock(clip)(outputClock(clip)(start));
}

/** A text that begins at the playhead, for as long as before if it can. */
export const textFrom = (clip: ClipRange, item: TextOverlay, time: number) =>
  startAt(clip, [item], item.id, time);

/** Heights to try for a new text, in percent. Faces are often in between. */
const HEIGHTS = [30, 44, 58, 20, 68, 84];
const STICKER_PLACES = [50, 26, 74];
/** How wide words may be that nobody has written yet. */
const ANY_WIDTH = 80;
type Place = { x: Span; y: Span };
const common = (a: Span, b: Span) =>
  Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

/** Roughly what a text covers, in percent of the frame. */
function placeOf(
  { aspect }: Pick<Project, "aspect">,
  { text, x, y, size }: Pick<TextOverlay, "text" | "x" | "y" | "size">,
): Place {
  const letters = letterSize(size, aspect);
  const sticker = isSticker(text);
  const lines = sticker ? 1 : text.split("\n").length * TEXT_LINE;
  return {
    x: spanAround(x, sticker ? letters : ANY_WIDTH, 0),
    y: spanAround(y, letters * lines * ASPECTS[aspect], 0),
  };
}

/** A place for a new text where it covers no other words, if there is one. */
function freePlace(
  project: Project,
  clip: Clip,
  range: Range,
  item: Pick<TextOverlay, "text" | "size">,
  /** Best there, if it can be. */
  first?: Pick<TextOverlay, "x" | "y">,
): Pick<TextOverlay, "x" | "y"> {
  const all: Span = [0, 100];
  const words = captionSpan(project);
  const taken: Place[] = [
    ...(words ? [{ x: all, y: words }] : []),
    ...(clip.headline?.trim() ? [{ x: all, y: headlineSpan(project) }] : []),
    ...(clip.texts ?? [])
      .filter(({ start, end }) => end > range.start && start < range.end)
      .map((other) => placeOf(project, other)),
  ];
  const usual = HEIGHTS.flatMap((y) =>
    (isSticker(item.text) ? STICKER_PLACES : [50]).map((x) => ({ x, y })),
  );
  const places = first ? [{ x: first.x, y: first.y }, ...usual] : usual;
  const covered = (place: Pick<TextOverlay, "x" | "y">) => {
    const own = placeOf(project, { ...item, ...place });
    return taken.reduce(
      (sum, { x, y }) => sum + common(own.x, x) * common(own.y, y),
      0,
    );
  };
  return places.reduce((best, place) =>
    covered(place) < covered(best) ? place : best,
  );
}

/** A few seconds from the playhead on, or the last ones of a clip. */
export function fewSeconds(clip: ClipRange, time: number): Range {
  // Once a clip has been played, the playhead rests where it is over.
  const at = near(time, clip.end) ? Math.min(time, clip.end - 0.01) : time;
  const [range] = placeCutaways(clip, [], at, 1);
  return range ?? { start: clip.start, end: clip.end };
}

/** A new text or sticker at the playhead. */
export function newText(
  /** With the clip's own settings applied. */
  project: Project,
  clip: Clip,
  time: number,
  {
    id,
    text = NEW_TEXT,
    like,
  }: {
    id: string;
    text?: string;
    /** Texts of one clip look alike, so this one's look is used again. */
    like?: TextOverlay;
  },
): TextOverlay {
  const range = fewSeconds(clip, time);
  if (isSticker(text)) {
    const item = { text, size: 20 };
    const place = freePlace(project, clip, range, item);
    const look = {
      style: "shadow",
      color: "#ffffff",
      animation: "pop",
    } as const;
    return { id, ...range, ...item, ...place, ...look };
  }
  if (!like) {
    const item = { text, size: 6 };
    const place = freePlace(project, clip, range, item);
    return { id, ...range, ...item, ...place, ...TEXT_LOOKS[0].look };
  }
  // One after another they share a place, but not at the same time. New ones
  // are in front, or somebody could cover them who is not even seen yet.
  const item = { ...like, id, ...range, text, behind: undefined };
  return { ...item, ...freePlace(project, clip, range, item, like) };
}

/** As big letters behind people, who cover a part of them but not all. */
export const bigBehind = (item: TextOverlay): TextOverlay => ({
  ...withLook(item, {
    style: "shadow",
    color: "#ffffff",
    font: "anton",
    animation: "fade",
  }),
  ...{ behind: true, size: 18, x: 50, y: 30 },
});

/** What a text says, whether or not that is what somebody wrote first. */
const saidBy = (clip: Clip, { id, text }: TextOverlay) =>
  [
    text,
    ...translationsOf(clip).map(([, { texts }]) => texts?.[id] ?? ""),
  ].flatMap((text) => text.trim() || []);
/**
 * The same text for every clip, as far from its beginning as in this one, or
 * from its end where that is nearer. Clips that have it already stay as they
 * are. Also tells how many clips got it.
 */
export function copyToClips(
  item: TextOverlay,
  from: Clip,
  clips: readonly Clip[],
  most: number,
  newId: () => string,
): { clips: Clip[]; count: number } {
  const clock = outputClock(from);
  const total = outputDuration(from);
  const first = clock(item.start);
  const last = clock(item.end);
  const atEnd = total - last < first;
  let count = 0;
  const [said] = saidBy(from, item);
  const rangeIn = (clip: Clip): Range => {
    if (isWhole(item, from)) return { start: clip.start, end: clip.end };
    const length = outputDuration(clip);
    const later = atEnd ? length - total : 0;
    const at = sourceClock(clip);
    return {
      start: at(Math.max(0, first + later)),
      end: at(Math.min(length, Math.max(0, last + later))),
    };
  };
  const next = clips.map((clip) => {
    if (clip.id === from.id) return clip;
    const texts = clip.texts ?? [];
    const range = rangeIn(clip);
    if (
      texts.length >= most ||
      range.start >= range.end ||
      secondsOnScreen(clip, range) < SHORTEST_TEXT ||
      texts.some((other) => saidBy(clip, other)[0] === said)
    )
      return clip;
    count++;
    const copy = { ...item, id: newId(), ...range };
    return withTextsFrom(
      { ...clip, texts: sortTexts([...texts, copy]) },
      from,
      new Map([[item.id, copy.id]]),
    );
  });
  return { clips: next, count };
}

/**
 * Rows for the timeline, so that no text covers another one there. Texts one
 * after another share a row.
 */
export function rowsOf(
  texts: readonly Pick<TextOverlay, "id" | "start" | "end">[],
): {
  rows: Map<string, number>;
  count: number;
} {
  const ends: number[] = [];
  const rows = new Map<string, number>();
  for (const { id, start, end } of [...texts].sort(
    (a, b) => a.start - b.start,
  )) {
    const free = ends.findIndex((taken) => taken <= start + 0.001);
    const row = free < 0 ? ends.length : free;
    ends[row] = end;
    rows.set(id, row);
  }
  return { rows, count: ends.length };
}
