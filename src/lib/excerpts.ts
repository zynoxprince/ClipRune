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
import { isSilent } from "./said";
import type { Project } from "./types";

/** A stretch of a file, and when that is heard in an excerpt from it. */
export type Stretch = Range & { from: Range };
/** Some of the videos of a source, as if there were no others. */
export type Excerpt = {
  /** How long they are together. */
  duration: number;
  parts: { start: number }[];
  /** What to read for it, in the order in which it is in the file. */
  stretches: Stretch[];
  /** Where everything in it is in the source. */
  back: Moves;
};

/** Some of the videos of a source. Each of them is named by its number. */
export function excerptOf(source: Parts, wanted: readonly number[]): Excerpt {
  const order = [...new Set(wanted)].sort((a, b) => a - b);
  const there = movesFor(source, order);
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

/** Tells in which video of a source something is, by its number. */
export function partOf(source: Parts): (item: Range) => number {
  const ranges = partRanges(source);
  return (item) => ranges.indexOf(rangeAt(ranges, middle(item)));
}
/**
 * The numbers of the videos that wait for captions, next to others that have
 * some. Where nothing has any, there is nothing to keep either.
 */
export function uncaptioned(
  project: Pick<Project, "cues" | "parts" | "duration" | "waveform">,
): number[] {
  const { cues, parts } = project;
  if (!cues.length || !parts?.length) return [];
  const captioned = new Set(cues.map(partOf(project)));
  const ranges = partRanges(project);
  return parts.flatMap(({ speechless }, part) =>
    captioned.has(part) || speechless || isSilent(project, ranges[part])
      ? []
      : [part],
  );
}
/**
 * Remembers in which videos nobody talks, after all of these were listened to.
 * Nobody has to be asked again whether they should have captions.
 */
export function listenedTo(
  { cues, parts, duration }: Pick<Project, "cues" | "parts" | "duration">,
  only?: readonly number[],
): Project["parts"] {
  if (!parts) return;
  const captioned = new Set(cues.map(partOf({ parts, duration })));
  return parts.map(({ speechless, ...part }, index) => {
    const isKnown = only && !only.includes(index);
    return (isKnown ? speechless : !captioned.has(index))
      ? { ...part, speechless: true }
      : part;
  });
}
