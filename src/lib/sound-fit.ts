import type { Range } from "./moves";
import { MARK_RATE, type Marks } from "./sound-marks";
import {
  createSearch,
  inSteps,
  limited,
  LONGEST,
  STEP_RATE,
  type Place,
} from "./sound-search";
import { divide, type Traced } from "./sound-spans";
import type { Traits } from "./sound-traits";
import { ALIKE, createWaveFit } from "./wave-fit";

/** A stretch of a video, and the same moments in a recording of its sound. */
export type Fit = Range & {
  /** Where the recording has the first of them, in seconds. */
  from: number;
  /** Seconds of the recording that go by in one second of the video. */
  pace: number;
};

/** So many seconds are looked for at once, and less only where that fails. */
const LONG = LONGEST;
const SHORT = 10;
/** Less than this can be found anywhere. */
const LEAST = 3;
/** Long videos are looked through in so many places at first. */
const SAMPLES = 60;
/** Less than this part of both is no recording of the same thing. */
const LEAST_SHARE = 0.1;
/** One place that fits very well is no better than several that fit well. */
const ENOUGH = 12;
/** How well something has to fit that is not where it was expected. */
const SURE = 20;
/** What has to speak for all of it: far more than for any two other sounds. */
const PROVEN = 120;
/** So many stretches that nobody has found are compared wave by wave. */
const ASKED = 8;
/** Two clocks never agree. In seconds, and for every second of a video. */
const LOOSE = 0.04;
const DRIFT = 0.001;
/** How exact one place is, in seconds. */
const EXACT = 0.003;
/** By how much two clocks usually differ, for every second. */
const USUAL_DRIFT = 0.0001;

/** A stretch that was looked for. */
type Stretch = Range & {
  places: Place[];
  /** How many places there were to choose from. */
  of: number;
  /** How much of it no other one has. */
  share: number;
};
/** Stretches that follow each other in the recording as they do in the video. */
type Run = { stretch: Stretch; place: Place }[];
/** Where a stretch is, and how much that counts. */
type Point = { time: number; offset: number; weight: number };
/** A recording is `offset + drift * time` seconds ahead of the video. */
type Line = { offset: number; drift: number };
type Found = Range & {
  line: Line;
  /** Whether the waves agree on it, so that it needs no other proof. */
  isClear?: boolean;
};

const middle = ({ start, end }: Range) => (start + end) / 2;
const at = ({ offset, drift }: Line, time: number) => offset + drift * time;
const fitOf = ({ start, end }: Range, line: Line): Fit => ({
  ...{ start, end, from: start + at(line, start), pace: 1 + line.drift },
});

/** Stretches of a range that begin so many seconds after each other. */
function stretchesOf(
  { start, end }: Range,
  length: number,
  apart = length / 2,
): Range[] {
  const long = Math.min(length, end - start);
  const count = Math.ceil((end - start - long) / apart);
  return Array.from({ length: count + 1 }, (_, index) => {
    const from = start + (count && (index * (end - start - long)) / count);
    return { start: from, end: from + long };
  });
}
/** What is left of some ranges without others. */
const without = (ranges: readonly Range[], others: readonly Range[]) =>
  others.reduce<Range[]>(
    (left, other) =>
      left.flatMap(({ start, end }) =>
        other.start < end && other.end > start
          ? [
              { start, end: Math.max(start, other.start) },
              { start: Math.min(end, other.end), end },
            ]
          : [{ start, end }],
      ),
    [...ranges],
  );

const isOnOneLine = (a: Run[number], b: Run[number]) =>
  Math.abs(a.place.offset - b.place.offset) <=
  LOOSE + DRIFT * (b.stretch.start - a.stretch.start);

/**
 * Chooses a place for each stretch, or none. Places on one line speak for each
 * other. One that is on no line with others has to fit very well.
 */
function runsOf(stretches: readonly Stretch[]): Run[] {
  type Choice = Run[number] & { score: number; before?: Choice };
  const choices: Choice[] = [];
  let best: Choice | undefined;
  for (const stretch of stretches) {
    const known = choices.length;
    const isElsewhere = Math.log(stretch.of) + SURE;
    for (const place of stretch.places) {
      const choice: Choice = { stretch, place, score: -isElsewhere };
      for (let index = 0; index < known; index++) {
        const before = choices[index];
        const costs = isOnOneLine(before, choice) ? 0 : isElsewhere;
        if (before.score - costs <= choice.score) continue;
        choice.score = before.score - costs;
        choice.before = before;
      }
      choice.score += (stretch.share * Math.min(ENOUGH, place.fit) ** 2) / 2;
      choices.push(choice);
      if (choice.score > (best?.score ?? 0)) best = choice;
    }
  }
  const runs: Run[] = [];
  for (let choice = best; choice; choice = choice.before) {
    const { before } = choice;
    if (!runs.length) runs.push([]);
    runs[0].unshift(choice);
    if (before && !isOnOneLine(before, choice)) runs.unshift([]);
  }
  return runs;
}

/** The line through some places. Few of them say little about its drift. */
function lineThrough(points: readonly Point[]): Line {
  const most = Math.max(...points.map(({ weight }) => weight));
  const sum = (of: (point: Point) => number) =>
    points.reduce((all, point) => all + (point.weight / most) * of(point), 0);
  const all = sum(() => 1);
  const time = sum((point) => point.time) / all;
  const offset = sum((point) => point.offset) / all;
  const drift =
    sum((point) => (point.time - time) * (point.offset - offset)) /
    (sum((point) => (point.time - time) ** 2) + (EXACT / USUAL_DRIFT) ** 2);
  return { offset: offset - drift * time, drift };
}

/**
 * How much speaks for the same sound along a line, for each step from the first
 * to the last. Silence in both says nothing, and something that only one of
 * them has speaks against it.
 */
function proofOf(
  video: readonly Float32Array[],
  recording: Marks,
  { line, start, end }: Found,
  [first, last]: readonly [number, number],
): Float64Array {
  const proof = new Float64Array(last - first + 1);
  const together = MARK_RATE / STEP_RATE;
  const [from, to] = [start, end].map((time) => Math.round(time * STEP_RATE));
  for (const [band, own] of video.entries()) {
    const marks = recording.bands[band];
    const heard = (step: number) => {
      const time = step / STEP_RATE;
      const mark = Math.round((time + at(line, time)) * MARK_RATE);
      let sum = 0;
      for (let next = mark; next < mark + together; next++)
        sum += marks[next] ?? 0;
      return sum / together;
    };
    let [ownSquares, otherSquares, common] = [0, 0, 0];
    for (let step = from; step < to; step++) {
      const other = heard(step);
      ownSquares += own[step] ** 2;
      otherSquares += other ** 2;
      common += own[step] * other;
    }
    const size = Math.sqrt(ownSquares / (to - from)) || 1;
    const otherSize = Math.sqrt(otherSquares / (to - from)) || 1;
    const alike = Math.max(
      0.05,
      Math.min(0.95, common / (to - from) / size / otherSize),
    );
    for (let step = first; step < last; step++) {
      const x = limited(own[step] / size);
      const y = limited(heard(step) / otherSize);
      proof[step - first + 1] +=
        (alike / (1 - alike ** 2)) * (x * y - (alike * (x ** 2 + y ** 2)) / 4);
    }
  }
  for (let index = 1; index < proof.length; index++)
    proof[index] += proof[index - 1];
  return proof;
}

/**
 * Finds out which moments of a video a recording has as well, although it began
 * at another time, with another microphone and another clock. Whoever stopped
 * one of both for a while gets a stretch for each time that both were on.
 */
export function fitSounds(
  video: Traits,
  recording: Traits,
  /** Where the video begins to show something else, in seconds. */
  breaks: readonly number[] = [],
): Fit[] {
  const steps = video.marks.bands.map(inSteps);
  const count = steps[0].length;
  const duration = count / STEP_RATE;
  const heard = recording.marks.bands[0].length / MARK_RATE;
  if (Math.min(duration, heard) < LEAST) return [];
  // The last one may be where the video ends, or a moment later.
  const edges = breaks.filter((time) => time < duration);
  const parts = [0, ...edges].map((start, index) => ({
    start,
    end: edges[index] ?? duration,
  }));
  const everywhere = { start: -LONG, end: heard + LONG };
  const { find, exactly } = createSearch(video.marks, recording.marks);
  const confirm = createWaveFit(video.wave, recording.wave);

  /**
   * Where in the recording a range of the video can be. Nobody can record
   * something later that was seen before, as long as nobody has edited it.
   */
  function roomFor(range: Range, found: readonly Found[]): Range {
    const before = found.findLast(({ end }) => end <= range.start);
    const after = found.find(({ start }) => start >= range.end);
    const start = before
      ? before.end + at(before.line, before.end)
      : everywhere.start;
    const end = after
      ? after.start + at(after.line, after.start)
      : everywhere.end;
    return start > end + 1 ? everywhere : { start: start - 1, end: end + 1 };
  }

  /** Looks for what nobody has found yet, in stretches of this length. */
  function look(
    length: number,
    found: readonly Found[] = [],
    apart = length / 2,
  ): Found[] {
    const open = without(parts, found).filter(
      ({ start, end }) => end - start >= LEAST,
    );
    const stretches = open.flatMap((range) => {
      const room = roomFor(range, found);
      const all = stretchesOf(range, length, apart);
      return all.map((stretch, index): Stretch => {
        // One at an end shares only one side with another one.
        const sides = Number(index > 0) + Number(index < all.length - 1);
        const share = apart < length ? 1 - sides / 4 : 1;
        return { ...stretch, share, ...find(stretch, room) };
      });
    });
    const runs = runsOf(stretches);
    return runs.map((run) => ({
      line: lineThrough(
        run.map(({ stretch, place }) => ({
          time: middle(stretch),
          ...exactly(stretch, place.offset),
        })),
      ),
      start: run[0].stretch.start,
      end: run[run.length - 1].stretch.end,
    }));
  }

  /**
   * What gets louder says too little about music, or about a few seconds from
   * far away. The right place is among the best ones nevertheless, and the waves
   * tell which of them it is.
   */
  function askWaves(found: readonly Found[]): Found[] {
    const all = without(parts, found).flatMap((range) => {
      const room = roomFor(range, found);
      const stretches = stretchesOf(range, LONG).map((one) => ({
        ...one,
        room,
      }));
      return range.end - range.start < LEAST ? [] : stretches;
    });
    const count = Math.min(ASKED, all.length);
    const clear = Array.from({ length: count }, (_, index) => {
      const stretch = all[Math.floor(((index + 0.5) * all.length) / count)];
      const { places } = find(stretch, stretch.room);
      const [best, next] = places
        .flatMap(
          ({ offset }) => confirm(fitOf(stretch, { offset, drift: 0 })) ?? [],
        )
        .sort((a, b) => b.height - a.height);
      // Music that repeats itself is as clear in several places.
      if (!best || (next && next.height > ALIKE * best.height)) return [];
      const { from, pace } = best.fit;
      const line = { offset: from - stretch.start * pace, drift: pace - 1 };
      return { ...stretch, line };
    }).flat();

    const runs = clear.reduce<(typeof clear)[]>((all, one) => {
      const run = all.at(-1) ?? [];
      const before = run.at(-1);
      const time = middle(one);
      const goesOn =
        before?.room === one.room &&
        Math.abs(at(before.line, time) - at(one.line, time)) < LOOSE;
      return goesOn ? all.with(-1, [...run, one]) : [...all, [one]];
    }, []);
    return runs.map((run) => ({
      line: lineThrough(
        run.map((one) => {
          const time = middle(one);
          return { time, offset: at(one.line, time), weight: 1 };
        }),
      ),
      ...{ start: run[0].start, end: run[run.length - 1].end, isClear: true },
    }));
  }

  /** Finds out where each of them really begins and ends. */
  function followed(found: readonly Found[]): Found[] {
    const traced = found.map((one, index): Traced => {
      const { line } = one;
      const least = (found[index - 1]?.start ?? 0) * STEP_RATE;
      const most = (found[index + 1]?.end ?? duration) * STEP_RATE;
      const pace = 1 + line.drift;
      const first = Math.ceil(
        Math.max(least, (-line.offset / pace) * STEP_RATE),
      );
      const last = Math.floor(
        Math.min(most, ((heard - line.offset) / pace) * STEP_RATE),
      );
      const span = [first, Math.max(first, last)] as const;
      const next = found[index + 1]?.line;
      const time = (one.end + (found[index + 1]?.start ?? 0)) / 2;
      return {
        first,
        proof: proofOf(steps, recording.marks, one, span),
        // While a recorder is off, a video goes on without it.
        lost: next
          ? Math.round((at(line, time) - at(next, time)) * STEP_RATE)
          : 0,
      };
    });
    const spans = divide(
      traced,
      new Set(edges.map((time) => Math.round(time * STEP_RATE))),
    );
    const sure = found.filter(({ isClear }, index) => {
      const { start, end, proof } = spans[index];
      const isLong = end - start >= LEAST * STEP_RATE;
      return proof > PROVEN || (isClear && isLong);
    });
    if (sure.length < found.length) return followed(sure);
    return spans.map(({ start, end }, index) => ({
      ...found[index],
      start: start / STEP_RATE,
      end: end / STEP_RATE,
    }));
  }

  /** The same with others that were found in between. */
  const together = (found: readonly Found[], more: readonly Found[]) =>
    followed([...found, ...more].sort((a, b) => a.start - b.start));

  // A recording is never shorter than what is between two places to look at.
  const apart = Math.max(LONG / 2, Math.min(duration / SAMPLES, heard / 2));
  let found = followed(look(LONG, [], apart));
  // What is nowhere in hours of it will not be found by looking closer.
  if (found.length || apart === LONG / 2) {
    if (apart > LONG / 2) found = together(found, look(LONG, found));
    found = together(found, look(SHORT, found));
  }
  found = together(found, askWaves(found));
  // A jingle may well be the same in two recordings of different things.
  const covered = found.reduce((sum, { start, end }) => sum + end - start, 0);
  if (covered < LEAST_SHARE * Math.min(duration, heard)) return [];

  return found.map((one) => {
    // Now that it is known how far it goes, all of it can be asked.
    const line = lineThrough(
      stretchesOf(one, LONG).map((stretch) => ({
        time: middle(stretch),
        ...exactly(stretch, at(one.line, middle(stretch))),
      })),
    );
    const nearly = fitOf(one, line);
    const { start, end, from, pace } = confirm(nearly)?.fit ?? nearly;
    // Nothing of it is before its beginning, or behind its end.
    const late = Math.max(0, -from / pace);
    return {
      ...{ start: start + late, from: from + late * pace, pace },
      end: Math.min(end, start + (heard - from) / pace),
    };
  });
}
