/** Moments of a finished clip, a fraction of a second apart. */
type Moments = readonly { time: number }[];

/** For how many seconds each moment counts. */
export const lastingOf = (moments: Moments): number[] =>
  moments.map(({ time }, index) => {
    const before = moments[index - 1]?.time ?? time;
    const next = moments[index + 1]?.time ?? time;
    return Math.min(0.5, (next - before) / 2);
  });

/** What it costs to end something after one of these moments, after two, … */
export function hasteOf(
  moments: Moments,
  { cost, seconds }: { cost: number; seconds: number },
): number[] {
  const steps = Math.max(1, moments.length - 1);
  const step = (moments[steps]?.time - moments[0]?.time) / steps;
  const count = Math.min(50, Math.round(seconds / step) || 0);
  return Array.from({ length: count }, (_, age) => cost * (1 - age / count));
}

/** Seconds that are only a matter of how numbers are rounded. */
const ROUNDING = 1e-6;
/**
 * Divides long stretches of something into several that are about as long as
 * usual, with something else in between.
 */
export function inTurns(
  moments: Moments,
  fits: readonly boolean[],
  { usual, between }: { usual: number; between: number },
): boolean[] {
  const turns = [...fits];
  for (let first = 0; first < fits.length; first++) {
    if (!fits[first]) continue;
    let last = first;
    while (fits[last + 1]) last++;
    const start = moments[first].time;
    const all = moments[last].time - start;
    const parts = Math.max(1, Math.round((all + between) / (usual + between)));
    const part = (all + between) / parts;
    for (let index = first; index <= last; index++)
      turns[index] =
        (moments[index].time - start) % part <= part - between + ROUNDING;
    first = last;
  }
  return turns;
}

/** Views change just before somebody begins to speak, in seconds. */
const LEAD = 0.1;
/** How long that can take, while nothing else happens. */
const PATIENCE = 1.2;
/** Nothing is seen for less than this because of it. */
const LEAST = 2;

/**
 * Lets a face have the frame from the beginning of a sentence on, and until one
 * begins, if there is any close by.
 */
export function toSpeech<View extends { time: number }>(
  views: readonly View[],
  starts: readonly number[],
  isFace: (view: View) => boolean,
): View[] {
  const placed: View[] = [];
  for (const [index, view] of views.entries()) {
    const before = placed.at(-1);
    const { time } = view;
    if (!before || isFace(view) === isFace(before)) {
      placed.push(view);
      continue;
    }
    const next = views[index + 1]?.time ?? Infinity;
    const [from, to] = isFace(view)
      ? [time, Math.min(time + PATIENCE, next - LEAST)]
      : [Math.max(time - PATIENCE, before.time + LEAST), time];
    const near = starts
      .map((start) => start - LEAD)
      .filter((start) => start >= from && start <= to)
      .sort((a, b) => Math.abs(a - time) - Math.abs(b - time));
    placed.push({ ...view, time: near[0] ?? time });
  }
  return placed;
}
