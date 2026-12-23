import {
  movedTime,
  movesBack,
  movesFor,
  placeOf,
  runsOf,
  type Moves,
  type Range,
} from "./moves";
import { partRanges, rangeAt, type Parts } from "./parts";
import { isSilent, shared } from "./said";
import type { Project } from "./types";

/** A stretch of a file, and when that is heard in an excerpt from it. */
export type Stretch = Range & { from: Range };
/** Some stretches of a source, as if there was nothing else in it. */
export type Excerpt = {
  /** How long they are together. */
  duration: number;
  parts: { start: number }[];
  /** What to read for it, in the order in which it is in the file. */
  stretches: Stretch[];
  /** Where everything in it is in the source. */
  back: Moves;
};

/** The videos of a source with these numbers, as stretches of it. */
export function videosOf(source: Parts, numbers: readonly number[]): Range[] {
  const ranges = partRanges(source);
  return numbers.map((number) => ranges[number]);
}

/** Closer than this, two moments are the same one for a video. */
const SAME = 0.0015;
/** The same source in more parts, so that each stretch is made of whole ones. */
function dividedBy({ parts, duration }: Parts, stretches: readonly Range[]) {
  const starts = parts?.length ? parts.map(({ start }) => start) : [0];
  for (const time of stretches.flatMap(({ start, end }) => [start, end]))
    if (
      time < duration - SAME &&
      starts.every((start) => Math.abs(start - time) >= SAME)
    )
      starts.push(time);
  starts.sort((a, b) => a - b);
  return { parts: starts.map((start) => ({ start })), duration };
}

/** Some stretches of a source, such as a few of its videos. */
export function excerptOf(source: Parts, wanted: readonly Range[]): Excerpt {
  const divided = dividedBy(source, wanted);
  const isWanted = saidWithin(wanted);
  const there = movesFor(
    divided,
    partRanges(divided).flatMap((part, at) => (isWanted(part) ? [at] : [])),
  );
  return {
    duration: there.places.at(-1)!.end,
    parts: there.places.map(({ start }) => ({ start })),
    stretches: runsOf(there).map((run) => {
      const last = run.at(-1)!;
      return {
        start: run[0].start,
        end: last.end,
        from: { start: run[0].from!.start, end: last.from!.end },
      };
    }),
    back: movesBack(there),
  };
}

/** Any stretches of a source, one right after the other. */
export function excerptFrom(
  /** In order, and apart from each other. */
  ranges: readonly Range[],
): Pick<Excerpt, "duration" | "stretches"> {
  let duration = 0;
  const stretches = ranges.map((from): Stretch => {
    const start = duration;
    duration += from.end - from.start;
    return { start, end: duration, from };
  });
  return { duration, stretches };
}

/** The same from sound that is in memory already. */
export function samplesOf(
  samples: Float32Array,
  { duration, stretches }: Pick<Excerpt, "duration" | "stretches">,
  sampleRate: number,
): Float32Array {
  const frame = (time: number) => Math.round(time * sampleRate);
  const excerpt = new Float32Array(frame(duration));
  for (const { start, from } of stretches) {
    const first = frame(from.start);
    const room = excerpt.length - frame(start);
    const last = Math.min(frame(from.end), first + room);
    excerpt.set(samples.subarray(first, last), frame(start));
  }
  return excerpt;
}

const middle = ({ start, end }: Range) => (start + end) / 2;
/** What was heard in an excerpt, at the times of its source. */
export const inSource = <T extends Range>(
  { back }: Pick<Excerpt, "back">,
  heard: readonly T[],
): T[] =>
  heard.map((item) => {
    // An excerpt has nothing in it that is not in its source.
    const place = placeOf(back, middle(item))!;
    const [start, end] = [item.start, item.end].map((time) =>
      movedTime(place, time),
    );
    return { ...item, start, end };
  });

/** A video ends one millisecond before the next one begins. */
const TICK = 0.001;
/** Tells whether something belongs to one of these stretches of a source. */
export const saidWithin =
  (stretches: readonly Range[]) =>
  (item: Range): boolean => {
    const time = middle(item);
    return stretches.some(
      ({ start, end }) => time >= start && time < end + TICK,
    );
  };
/** Tells in which video of a source something is, by its number. */
export function partOf(source: Parts): (item: Range) => number {
  const ranges = partRanges(source);
  return (item) => ranges.indexOf(rangeAt(ranges, middle(item)));
}

/**
 * What waits for captions, next to all that has some: whole videos, and voices
 * that somebody has recorded over others. Where nothing has any, there is
 * nothing to keep either.
 */
export function uncaptioned(
  project: Pick<
    Project,
    "cues" | "parts" | "duration" | "waveform" | "unwritten"
  >,
): Range[] {
  const { cues, parts = [], unwritten = [] } = project;
  if (!cues.length) return [];
  const captioned = new Set(cues.map(partOf(project)));
  return partRanges(project).flatMap((video, part) => {
    if (!captioned.has(part))
      return parts[part]?.speechless || isSilent(project, video) ? [] : [video];
    return unwritten.flatMap((voice) => {
      const inside = shared(voice, video);
      // Somebody can have written down what it says, or what was said before.
      return inside && !cues.some(saidWithin([inside])) ? [inside] : [];
    });
  });
}
/** The numbers of the videos that are in some stretches as a whole. */
export const videosIn = (source: Parts, stretches: readonly Range[]) =>
  partRanges(source).flatMap(({ start, end }, part) =>
    stretches.some((range) => range.start <= start && range.end >= end)
      ? [part]
      : [],
  );
/**
 * Remembers what was listened to, and in which videos nobody talks. Nobody has
 * to be asked again whether these should have captions.
 */
export function listenedTo(
  project: Pick<Project, "cues" | "parts" | "duration" | "unwritten">,
  /** All of it, if nobody says anything else. */
  only?: readonly Range[],
): Pick<Project, "parts" | "unwritten"> {
  const { cues, parts, unwritten } = project;
  const rest = only
    ? unwritten?.filter((voice) => !saidWithin(only)(voice))
    : undefined;
  const heard = only && videosIn(project, only);
  const captioned = new Set(cues.map(partOf(project)));
  return {
    unwritten: rest?.length ? rest : undefined,
    parts: parts?.map(({ speechless, ...part }, index) => {
      const isKnown = heard && !heard.includes(index);
      return (isKnown ? speechless : !captioned.has(index))
        ? { ...part, speechless: true }
        : part;
    }),
  };
}
