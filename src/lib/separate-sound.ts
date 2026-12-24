import { amplitude } from "./loudness";
import { connected, type Range } from "./moves";
import type { OwnSound } from "./overdub";
import type { Fit } from "./sound-fit";
import { loudnessIn, TARGET_LOUDNESS } from "./sound-mix";
import { formatTime } from "./transcript";
import type { Waveform } from "./waveform";

/** What somebody wants to hear where there is a separate recording. */
export type SoundWishes = {
  /** What becomes of the video's own sound there. */
  own: OwnSound;
  /** What is left of it if it gets quieter, in percent. */
  left: number;
  /** How loud the recording is, compared to what fits, in percent. */
  volume: number;
  /** So many milliseconds later than where it was found. */
  later: number;
  /**
   * All of it is heard on both sides. As long as nobody has decided that, it
   * is wherever one side would hear too little.
   */
  isMono?: boolean;
};
export const SOUND_WISHES: SoundWishes = {
  own: "off",
  left: 20,
  volume: 100,
  later: 0,
};
/** What is left of a video's own sound, from 0 to 1. */
export const leftOf = ({ own, left }: SoundWishes) =>
  own === "off" ? 0 : own === "keep" ? 1 : left / 100;

/** Recordings are heard this much later, or earlier. */
export const heardLater = (fits: readonly Fit[], later: number): Fit[] =>
  fits.map((fit) => ({ ...fit, from: fit.from - (later / 1000) * fit.pace }));

/** A recording that begins at some moment of a video, maybe before it does. */
export function placedAt(
  begins: number,
  { duration, seconds }: { duration: number; seconds: number },
): Fit[] {
  const start = Math.max(0, begins);
  const end = Math.min(seconds, begins + duration);
  return end > start ? [{ start, end, from: start - begins, pace: 1 }] : [];
}

/** Nobody has to know about it if less than this is missing. */
const NOTHING = 0.5;
/** Where a recording fits, for somebody who wonders whether that is right. */
export function describeFits(
  /** In the order in which they are heard. */
  fits: readonly Range[],
  /** How long the video is. */
  seconds: number,
  /** What people call it. */
  word: string,
): string {
  if (!fits.length) return `Nothing in it sounds like this ${word}.`;
  const [first, last] = [fits[0], fits[fits.length - 1]];
  const [from, to] = [first.start, last.end].map((time) =>
    formatTime(time, true),
  );
  if (fits.length > 1)
    return `Fits in ${fits.length} places between ${from} and ${to}.`;
  return first.start < NOTHING && seconds - last.end < NOTHING
    ? `Fits the whole ${word}.`
    : `Fits from ${from} to ${to}.`;
}
/** How much of a video stays without them, if anybody can hear that. */
export function describeRest(
  recordings: readonly { fits: readonly Range[] }[],
  seconds: number,
  /** There is nothing else to hear in it. */
  isSilent: boolean,
): string | undefined {
  const covered = connected(
    recordings
      .flatMap(({ fits }) => fits)
      .toSorted((a, b) => a.start - b.start),
  ).reduce((sum, { start, end }) => sum + end - start, 0);
  if (!covered || seconds - covered < NOTHING) return;
  const [some, all] = [covered, seconds].map((time) => formatTime(time, true));
  return `The new sound covers ${some} of ${all}. The rest ${isSilent ? "stays silent" : "keeps its own"}.`;
}

/** Where a stretch ends in the recording. */
const endOf = ({ start, end, from, pace }: Fit) => from + (end - start) * pace;

/** Shorter gaps than this between two recordings are none. */
const LONGEST_GAP = 1;
/** Where a stretch ends is not known better than this. */
const ROUGHLY = 0.1;
/**
 * Lets recordings that follow each other almost at once meet, as far as they
 * reach. Recorders divide a long one into several files, and nobody can hear
 * where exactly a silent one ends.
 */
export function withoutGaps(
  recordings: readonly { fits: readonly Fit[]; duration: number }[],
  /** How long the video is. */
  seconds: number,
): Fit[][] {
  const changed = recordings.map(({ fits, duration }) =>
    fits.map((fit) => {
      // What other stretches have of a recording is only heard there.
      const [first, last] = [fit.from, endOf(fit)];
      const before = fits.map(endOf).filter((end) => end <= first + ROUGHLY);
      const after = fits
        .map(({ from }) => from)
        .filter((from) => from >= last - ROUGHLY);
      const unused = Math.max(0, first - Math.max(0, ...before));
      const rest = Math.max(0, Math.min(duration, ...after) - last);
      return {
        fit: { ...fit },
        earliest: fit.start - unused / fit.pace,
        latest: fit.end + rest / fit.pace,
      };
    }),
  );
  const pieces = changed.flat().sort((a, b) => a.fit.start - b.fit.start);
  /** The one that goes on for longest so far. */
  let last: (typeof pieces)[number] | undefined;
  for (const next of [...pieces, undefined]) {
    const from = last?.fit.end ?? 0;
    const to = next?.fit.start ?? seconds;
    if (to > from && to - from <= LONGEST_GAP) {
      const until = last ? Math.min(to, last.latest) : from;
      const since = next ? Math.max(from, next.earliest) : to;
      // They meet in the middle, or as near to it as they can.
      const joint = Math.min(until, Math.max(since, (from + to) / 2));
      if (last) last.fit.end = joint;
      if (next) {
        const start = Math.max(since, joint);
        next.fit.from -= (next.fit.start - start) * next.fit.pace;
        next.fit.start = start;
      }
    }
    if (next && !(last && last.fit.end >= next.fit.end)) last = next;
  }
  return changed.map((fits) => fits.map(({ fit }) => fit));
}

/** A recording that somebody wants to use, and what is known about it. */
export type Recording = {
  fits: readonly Fit[];
  /** In seconds. */
  duration: number;
  waveform?: Waveform;
};
/** Where each of them is heard in the end, and how loud. */
export function plannedFor(
  recordings: readonly Recording[],
  {
    video,
    seconds,
    wishes,
  }: {
    /** What is known about its own sound, if it has any. */
    video?: Waveform;
    /** How long it is. */
    seconds: number;
    wishes: SoundWishes;
  },
): { fits: Fit[]; gain: number }[] {
  const places = withoutGaps(recordings, seconds).map((fits) =>
    heardLater(fits, wishes.later),
  );
  const gains = gainsFor(
    recordings.map(({ waveform }, index) => ({
      ...{ fits: places[index], waveform },
    })),
    video,
  );
  return places.map((fits, index) => ({
    ...{ fits, gain: (gains[index] * wishes.volume) / 100 },
  }));
}

/** As loud as either of both, but neither hard to hear nor too loud. */
const QUIETEST = -23;
/** What was recorded very quietly brings all its noise along. */
const MAX_BOOST = 30;

/**
 * How much louder each recording gets, so that all of them are as loud as the
 * loudest one, or as the video itself where they are heard.
 */
export function gainsFor(
  recordings: readonly { fits: readonly Fit[]; waveform?: Waveform }[],
  video: Waveform | undefined,
): number[] {
  const loudnessOf = (
    waveform: Waveform | undefined,
    ranges: readonly Range[],
  ) => {
    if (!waveform) return undefined;
    // One that was moved by hand can begin or end within a stretch.
    const inside = ranges
      .map(({ start, end }) => ({
        start: Math.max(0, start),
        end: Math.min(waveform.duration, end),
      }))
      .filter(({ start, end }) => end > start);
    const heard = connected(inside.sort((a, b) => a.start - b.start));
    if (!heard.length) return undefined;
    return loudnessIn(
      waveform,
      heard.map(({ start, end }) => [start, end]),
    );
  };
  const own = loudnessOf(
    video,
    recordings.flatMap(({ fits }) => fits),
  );
  const heard = recordings.map(({ fits, waveform }) =>
    loudnessOf(
      waveform,
      fits.map((fit) => ({ start: fit.from, end: endOf(fit) })),
    ),
  );
  const loudest = Math.max(
    ...[own, ...heard].map((loudness = QUIETEST) => loudness),
    QUIETEST,
  );
  const wanted = Math.min(TARGET_LOUDNESS, loudest);
  return heard.map((loudness) =>
    loudness === undefined
      ? 1
      : amplitude(Math.min(MAX_BOOST, wanted - loudness)),
  );
}
