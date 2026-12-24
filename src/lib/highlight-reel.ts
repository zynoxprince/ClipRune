import { movementIn, projectForClip } from "./appearance";
import { withTextsFrom } from "./clip-languages";
import { soundsIn, sortSounds } from "./clip-sounds";
import { cropFocusAtTime, MAX_CROP_KEYFRAMES } from "./crop-motion";
import {
  heardIn,
  keptRanges,
  keptSeconds,
  MIN_CUT_SECONDS,
  momentsOf,
  normalizeCuts,
  removedSeconds,
  speedOf,
} from "./cuts";
import { idiomOf } from "./idiom";
import { suggestClips } from "./local-suggestions";
import { PROJECT_LIMITS } from "./project-limits";
import { aimAgain, scenesAgain } from "./reframe";
import {
  SCENE_KEYS,
  sceneAt,
  scenesOf,
  tidyScenes,
  withScenes,
} from "./scenes";
import {
  MAX_SCENES,
  PART_ZOOM,
  ROOM_KEYS,
  SPLIT_KEYS,
  splitViewAt,
} from "./split-view";
import { soundsBetween } from "./sound-edits";
import { soundsFor } from "./sound-settings";
import { closes, sortTexts } from "./text-overlays";
import { betweenIn, type Between } from "./transitions";
import type {
  Clip,
  ClipSound,
  Cue,
  Cut,
  Project,
  SplitKeyframe,
  Scene,
  TextOverlay,
  VisualSettings,
} from "./types";

type Range = { start: number; end: number };
/** What one clip brings to a reel. */
export type ReelPart = {
  clip: Clip;
  /** Source times, in order and without what the clip leaves out. */
  ranges: Range[];
  /** How much of the video that is. */
  seconds: number;
  /** What is said first, where only a part of the clip was picked. */
  line?: string;
};
/** Less than this is too short to understand a thought. */
const SHORTEST_LINE = 5;
/** Longer lines from one clip leave too little time for the others. */
const LONGEST_LINE = 25;

const lengthOf = (ranges: readonly Range[]) =>
  ranges.reduce((sum, { start, end }) => sum + (end - start), 0);
const partOf = (clip: Clip, within: Range, line?: string): ReelPart => {
  const ranges = keptRanges(clip)
    .map(([start, end]) => ({
      start: Math.max(start, within.start),
      end: Math.min(end, within.end),
    }))
    .filter(({ start, end }) => end - start >= MIN_CUT_SECONDS);
  return { clip, ranges, seconds: lengthOf(ranges), line };
};
const inOrder = (parts: ReelPart[]) =>
  parts
    .filter(({ ranges }) => ranges.length)
    .sort((a, b) => a.ranges[0].start - b.ranges[0].start);

/**
 * Whether a clip is put together from moments far apart already. A clip that
 * only leaves out a sentence or two is still an ordinary one.
 */
export const isReel = (clip: Clip) =>
  momentsOf(clip).length > 1 && removedSeconds(clip) > keptSeconds(clip);

/** A reel plays at one speed: the one that all of its clips have, if any. */
const speedOfAll = (clips: readonly Clip[]) => {
  const [first = 1, ...others] = clips.map(speedOf);
  return others.every((speed) => speed === first) ? first : 1;
};
export const reelSpeed = (parts: readonly ReelPart[]) =>
  speedOfAll(parts.map(({ clip }) => clip));

/** What a clip would be remembered for, in at most this much of the video. */
function strongestPart(
  project: Pick<Project, "cues" | "parts">,
  clip: Clip,
  seconds: number,
): ReelPart {
  const heard = heardIn(clip);
  const middle = (cue: Cue) => {
    const at = (cue.start + cue.end) / 2;
    return { start: at, end: at + 1e-6 };
  };
  const cues = project.cues.filter((cue) => heard(middle(cue)));
  const parts = project.parts?.filter(({ start }) => start < clip.end);
  const find = (minDuration: number) =>
    suggestClips(
      { cues, duration: clip.end, parts },
      {
        minDuration,
        maxDuration: seconds,
        count: 1,
        // A single clip may be too short to tell which language that is.
        idiom: idiomOf(project.cues),
      },
    ).at(0);
  // A single sentence rarely explains itself, so a second one may join it.
  const best = find(seconds / 2) ?? find(Math.min(3, seconds / 2));
  if (best) return partOf(clip, best, best.hook);
  // No sentence is short enough, so take as much of the opening as fits.
  const latest = Math.min(clip.end, clip.start + seconds);
  const ends = cues
    .map(({ end }) => end)
    .filter((end) => end > clip.start + seconds / 2 && end <= latest);
  return partOf(clip, {
    start: clip.start,
    end: ends.length ? Math.max(...ends) : latest,
  });
}

/**
 * What goes into a reel, in the order it happened: all of every clip, or only
 * its strongest lines when there is a limit of so many seconds.
 */
export function planReel(
  project: Pick<Project, "cues" | "parts">,
  clips: readonly Clip[],
  seconds?: number,
): ReelPart[] {
  if (!seconds) return inOrder(clips.map((clip) => partOf(clip, clip)));
  // The best clips come first when there is not enough time for all of them.
  const ranked = [...clips]
    .sort((a, b) => (b.score ?? 50) - (a.score ?? 50))
    .slice(0, Math.max(1, Math.floor(seconds / SHORTEST_LINE)));
  const room = seconds * speedOfAll(ranked);
  const share = Math.min(LONGEST_LINE, room / ranked.length);
  const parts = ranked.map((clip) => strongestPart(project, clip, share));
  let left = parts.reduce((rest, part) => rest - part.seconds, room);
  // Short lines leave time, in which others may say a sentence more.
  for (let round = 0; round < 3; round++)
    for (const [index, part] of parts.entries()) {
      const more = left / (parts.length - index);
      if (more < 1) break;
      const longer = strongestPart(
        project,
        part.clip,
        Math.min(LONGEST_LINE, part.seconds + more),
      );
      if (longer.seconds <= part.seconds) continue;
      left -= longer.seconds - part.seconds;
      parts[index] = longer;
    }
  return inOrder(parts);
}

/** Everything that is in at least one part, merged where parts overlap. */
function unionOf(parts: readonly ReelPart[]): Range[] {
  const merged: Range[] = [];
  const all = parts
    .flatMap(({ ranges }) => ranges)
    .sort((a, b) => a.start - b.start);
  for (const range of all) {
    const last = merged[merged.length - 1];
    if (last && range.start - last.end < MIN_CUT_SECONDS)
      last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

/** One clip that shows the parts one after another, with cuts in between. */
export function makeReel(
  project: Project,
  parts: readonly ReelPart[],
  { id, transition, sound }: { id: string } & Between,
): Clip | undefined {
  const shown = unionOf(parts);
  if (!shown.length) return;
  const range = { start: shown[0].start, end: shown[shown.length - 1].end };
  const own = parts.flatMap(({ clip }) => clip.cuts ?? []);
  const cuts = shown.slice(1).map((next, index): Cut => {
    const start = shown[index].end;
    const end = next.start;
    // Pauses that a clip leaves out are still pauses in the reel.
    const source = own.find((cut) => cut.start <= start && cut.end >= end);
    return { start, end, kind: source?.kind ?? "manual" };
  });
  const look = sharedLook(project, parts);
  const appearance: Partial<VisualSettings> = {
    ...look,
    ...framingOf({ ...project, ...look }, project, parts, range),
    ...(transition !== (project.transition ?? "none") && { transition }),
  };
  // Other things may have a sound in all of them, too.
  const styled = { ...project, ...look };
  if (sound !== betweenIn(styled).sound)
    appearance.soundFor = soundsFor(styled.soundFor, "jumps", sound);
  const texts = textsOf(parts);
  const sounds = soundsOf(parts);
  const names = new Set(project.clips.map(({ title }) => title));
  let title = "Highlights";
  for (let count = 2; names.has(title); count++) title = `Highlights ${count}`;
  const reel: Clip = {
    id,
    title,
    reason: parts.some(({ line }) => line)
      ? `The strongest lines of ${countClips(parts.length)}.`
      : `${countClips(parts.length)} in one video.`,
    ...range,
    cuts: normalizeCuts(cuts, range),
    ...(reelSpeed(parts) !== 1 && { speed: reelSpeed(parts) }),
    ...(texts && { texts }),
    ...(sounds && { sounds }),
    ...(Object.keys(appearance).length > 0 && { appearance }),
  };
  const ids = new Map(texts?.map(({ id }) => [id, id]));
  return parts.reduce((next, { clip }) => withTextsFrom(next, clip, ids), reel);
}

/**
 * The texts of all moments. What stays until a clip is over says goodbye or
 * belongs to all of it, and would be wrong in the middle of a reel.
 */
function textsOf(parts: readonly ReelPart[]) {
  const texts = new Map<string, TextOverlay>();
  for (const { clip, ranges } of parts)
    for (const item of clip.texts ?? [])
      if (
        !closes(item, clip) &&
        ranges.some(({ start, end }) => item.end > start && item.start < end)
      )
        texts.set(item.id, item);
  return sortTexts([...texts.values()].slice(0, PROJECT_LIMITS.textsPerClip));
}
/** Each sound in what the reel has of its clip. */
function soundsOf(parts: readonly ReelPart[]) {
  const sounds = new Map<string, ClipSound>();
  for (const { clip, ranges } of parts)
    for (const range of ranges)
      for (const item of soundsBetween(soundsIn(clip), range) ?? [])
        sounds.set(item.id, item);
  return sortSounds(
    [...sounds.values()].slice(0, PROJECT_LIMITS.soundsPerClip),
  );
}

const countClips = (count: number) => `${count} clip${count === 1 ? "" : "s"}`;

/** The keys that place the picture, which differ from shot to shot. */
const FRAMING = ["cropX", "cropY", "cropKeyframes"] as const;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Where all clips agree to look or sound different from the project. */
function sharedLook(
  project: Project,
  parts: readonly ReelPart[],
): Partial<VisualSettings> {
  const [first, ...rest] = parts.map(({ clip }) =>
    projectForClip(project, clip),
  );
  const elsewhere: readonly string[] = [
    ...FRAMING,
    ...SCENE_KEYS,
    "splitKeyframes",
    "transition",
  ];
  const keys = Object.keys(parts[0].clip.appearance ?? {}).filter(
    (key) => !elsewhere.includes(key),
  ) as (keyof VisualSettings)[];
  return Object.fromEntries(
    keys
      .filter(
        (key) =>
          first[key] !== undefined &&
          !same(first[key], project[key]) &&
          rest.every((other) => same(other[key], first[key])),
      )
      .map((key) => [key, first[key]]),
  );
}

/** Keeps every moment framed the way its clip was, where clips differ. */
function framingOf(
  reel: Project,
  project: Project,
  parts: readonly ReelPart[],
  range: Range,
): Partial<VisualSettings> | undefined {
  const styled = parts.map(({ clip }) => projectForClip(project, clip));
  const split = canShare(styled);
  const alike = (than: Project, keys: readonly (keyof VisualSettings)[]) =>
    styled.every((clip) => keys.every((key) => same(clip[key], than[key])));
  /** The clip that shows some moment of the reel, with its settings. */
  const settingsAt = (time: number, of: readonly Project[]) => {
    const index = parts.findIndex(({ clip }) =>
      heardIn(clip)({ start: time, end: time + 1e-6 }),
    );
    return of[Math.max(0, index)];
  };
  const moments = momentsOf({ ...range, cuts: gapsOf(parts) }).map(
    ({ start, end }) => ({ start, end, middle: (start + end) / 2 }),
  );
  const scenesIn = (of: readonly Project[]) => {
    const scenes = tidyScenes(
      moments.flatMap(({ start, end, middle }) =>
        scenesBetween(settingsAt(middle, of), start, end),
      ),
    );
    // Better none than only the first ones, which would never end.
    const some = scenes.length && scenes.length <= MAX_SCENES;
    const layout = split ? ({ frameMode: "split" } as const) : reel;
    return some ? withScenes(layout, scenes) : undefined;
  };
  const aims = SPLIT_KEYS.filter((key) => key !== "splitScenes");
  if (split && alike(reel, ["frameMode", "cropZoom", ...aims, ...ROOM_KEYS]))
    return scenesIn(styled);
  const room = split ? roomOfFirst(styled) : {};
  const framed = styled.map((clip) => {
    if (!split) return onlyViewIn(reel, clip);
    const placed = { ...clip, ...room };
    return clip.frameMode === "split"
      ? { ...placed, ...aimAgain(clip, placed) }
      : clip;
  });
  if (!split && alike(project, FRAMING)) return scenesIn(framed);
  const stops: { time: number; at: number; settings: Project }[] = [];
  const add = (at: number, settings: Project) => {
    const previous = stops[stops.length - 1]?.time ?? -1;
    // Points may not share a time, even where one moment follows another.
    const time = at > previous ? at : previous + 0.001;
    if (time <= range.end) stops.push({ time, at, settings });
  };
  for (const { start, end, middle } of moments) {
    const settings = settingsAt(middle, framed);
    add(start, settings);
    for (const { time } of settings[movementIn(settings)] ?? [])
      if (time > start && time < end) add(time, settings);
    add(end, settings);
  }
  if (stops.length > MAX_CROP_KEYFRAMES) return;
  if (split)
    return {
      frameMode: "split",
      ...room,
      splitKeyframes: stops.map(({ time, at, settings }) => ({
        time,
        parts: viewsAt(settings, at, reel.cropZoom),
      })),
      ...scenesIn(framed),
    };
  return {
    cropKeyframes: stops.map(({ time, at, settings }) => ({
      time,
      ...cropFocusAtTime(settings, at),
    })),
    ...scenesIn(framed),
  };
}

/** A clip whose closer looks are as close in the layout of a reel. */
function onlyViewIn(reel: Project, clip: Project): Project {
  const { cropX, cropY, cropKeyframes, cropScenes } = clip;
  const placed = { ...reel, cropX, cropY, cropKeyframes, cropScenes };
  // Two views cannot be told from one, whatever was chosen for that before.
  if ([reel, clip].some(({ frameMode }) => frameMode === "split"))
    return { ...placed, cropScenes: [], splitScenes: [] };
  return { ...placed, ...scenesAgain(clip, placed) };
}

/** What is seen of a clip from one moment to another. */
function scenesBetween(settings: Project, start: number, end: number): Scene[] {
  const scenes = scenesOf(settings) ?? [];
  return [
    { ...sceneAt(scenes, start), time: start },
    ...scenes.filter(({ time }) => time > start && time < end),
  ];
}
/** A split screen can also give all of the frame to one view, but no other. */
function canShare(clips: readonly Project[]) {
  const layouts = clips.map(({ frameMode = "fill" }) => frameMode);
  return (
    layouts.includes("split") &&
    layouts.every((layout) => layout === "split" || layout === "fill")
  );
}
/** A reel divides its frame only in one way: that of its first split screen. */
function roomOfFirst(clips: readonly Project[]) {
  const first = clips.find(({ frameMode }) => frameMode === "split");
  if (!first) return {};
  const { splitShape = 0, splitShape2 = 0 } = first;
  const { splitCorner, splitCornerSize, splitCornerShape } = first;
  return {
    splitShape,
    splitShape2,
    ...(splitCorner && { splitCorner }),
    ...(splitCornerSize && { splitCornerSize }),
    ...(splitCornerShape && { splitCornerShape }),
  };
}
/** What a clip shows, in a reel that may be zoomed in differently. */
function viewsAt(
  settings: Project,
  time: number,
  reelZoom = 100,
): SplitKeyframe["parts"] {
  const { cropZoom = 100, frameMode } = settings;
  const views: SplitKeyframe["parts"] =
    frameMode === "split"
      ? splitViewAt(settings, time)
      : [cropFocusAtTime(settings, time)];
  const { min, max } = PART_ZOOM;
  return views.map(({ x, y, zoom = 100 }) => ({
    x,
    y,
    zoom: Math.min(max, Math.max(min, (zoom * cropZoom) / reelZoom)),
  })) as SplitKeyframe["parts"];
}
const gapsOf = (parts: readonly ReelPart[]): Cut[] => {
  const shown = unionOf(parts);
  return shown.slice(1).map((next, index) => ({
    start: shown[index].end,
    end: next.start,
    kind: "manual",
  }));
};

/** How long a reel of these parts plays. */
export const reelSeconds = (parts: readonly ReelPart[]) =>
  lengthOf(unionOf(parts)) / reelSpeed(parts);
