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
/** Two clocks never agree. In seconds, and for every second of a video. */
const LOOSE = 0.04;
const DRIFT = 0.001;
/** How exact one place is, in seconds. */
const EXACT = 0.003;
/** What is known of two clocks before listening: they differ by about 0.01 %. */
const CLOCKS = { drift: 0, certainty: 1e8 };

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
type Line = { offset: number; drift: number; certainty: number };
type Found = Range & { line: Line };

const middle = ({ start, end }: Range) => (start + end) / 2;
const at = ({ offset, drift }: Line, time: number) => offset + drift * time;

/** Stretches of a range that begin so many seconds after each other. */
function stretchesOf(
  { start, end }: Range,
  length: number,
  apart = length / 2,
): Range[] {
  const long = Math.min(length, end - start);
  const count = Math.ceil((end - start - long) / Math.min(apart, long));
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

/** The line that goes through most places, whatever a few others say. */
function lineThrough(
  points: readonly Point[],
  /** What its drift should be if they do not know better. */
  likely: Pick<Line, "drift" | "certainty">,
): Line {
  let line: Line = { offset: points[0].offset, ...likely };
  for (let round = 0; round < 10; round++) {
    const weights = points.map(({ time, offset, weight }) =>
      round ? weight / (1 + ((offset - at(line, time)) / EXACT) ** 2) : weight,
    );
    const most = Math.max(...weights);
    const sum = (of: (point: Point) => number) =>
      points.reduce(
        (all, point, index) => all + (weights[index] / most) * of(point),
        0,
      );
    const all = sum(() => 1);
    const time = sum((point) => point.time) / all;
    const offset = sum((point) => point.offset) / all;
    const certainty = sum((point) => (point.time - time) ** 2) / EXACT ** 2;
    const slope =
      sum((point) => (point.time - time) * (point.offset - offset)) /
      EXACT ** 2;
    const drift =
      (slope + likely.certainty * likely.drift) /
      (certainty + likely.certainty);
    line = { offset: offset - drift * time, drift, certainty };
  }
  return line;
}
/** Lines through several runs of places, heard by the same two clocks. */
function linesThrough(runs: readonly Point[][]): Line[] {
  const alone = runs.map((points) => lineThrough(points, CLOCKS));
  const certainty = alone.reduce((sum, line) => sum + line.certainty, 0);
  const drift = alone.reduce(
    (sum, line) => sum + (line.drift * line.certainty) / (certainty || 1),
    0,
  );
  const likely = certainty > CLOCKS.certainty ? { drift, certainty } : CLOCKS;
  return runs.map((points) => lineThrough(points, likely));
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
  video: Marks,
  recording: Marks,
  /** Where the video begins to show something else, in seconds. */
  breaks: readonly number[] = [],
): Fit[] {
  const steps = video.bands.map(inSteps);
  const count = steps[0].length;
  const duration = count / STEP_RATE;
  const heard = recording.bands[0].length / MARK_RATE;
  if (Math.min(duration, heard) < LEAST) return [];
  const edges = breaks.filter((time) => time > 0 && time < duration);
  const parts = [0, ...edges].map((start, index) => ({
    start,
    end: edges[index] ?? duration,
  }));
  const { find, exactly } = createSearch(video, recording);

  /**
   * Where in the recording a range of the video can be. Nobody can record
   * something later that was seen before, as long as nobody has edited it.
   */
  function roomFor(range: Range, found: readonly Found[]): Range {
    const before = found.findLast(({ end }) => end <= range.start);
    const after = found.find(({ start }) => start >= range.end);
    const all = { start: -LONG, end: heard + LONG };
    const start = before ? before.end + at(before.line, before.end) : all.start;
    const end = after ? after.start + at(after.line, after.start) : all.end;
    return start > end + 1 ? all : { start: start - 1, end: end + 1 };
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
    const lines = linesThrough(
      runs.map((run) =>
        run.map(({ stretch, place }) => ({
          time: middle(stretch),
          ...exactly(stretch, place.offset),
        })),
      ),
    );
    return runs.map((run, index) => ({
      line: lines[index],
      start: run[0].stretch.start,
      end: run[run.length - 1].stretch.end,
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
        proof: proofOf(steps, recording, one, span),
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
    const weakest = spans.reduce(
      (least, { proof }, index) => (proof < spans[least].proof ? index : least),
      0,
    );
    if (spans.length && spans[weakest].proof < SURE * 2)
      return followed(found.filter((_, index) => index !== weakest));
    return spans.map(({ start, end }, index) => ({
      line: found[index].line,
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
  if (apart > LONG / 2) {
    // What is nowhere in hours of it will not be found by looking closer.
    if (!found.length) return [];
    found = together(found, look(LONG, found));
  }
  found = together(found, look(SHORT, found));
  const covered = found.reduce((sum, { start, end }) => sum + end - start, 0);
  if (covered < LEAST_SHARE * Math.min(duration, heard)) return [];

  const lines = linesThrough(
    found.map((one) =>
      stretchesOf(one, LONG).map((stretch) => ({
        time: middle(stretch),
        ...exactly(stretch, at(one.line, middle(stretch))),
      })),
    ),
  );
  return found.map(({ start, end }, index) => ({
    ...{ start, end },
    from: Math.max(0, start + at(lines[index], start)),
    pace: 1 + lines[index].drift,
  }));
}
