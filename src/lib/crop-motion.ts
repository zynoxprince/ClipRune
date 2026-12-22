import { areApart, type Pictures } from "./pictures";
import type { CropKeyframe, VisualSettings } from "./types";

/** Enough to follow people through half an hour of hectic video. */
export const MAX_CROP_KEYFRAMES = 2_000;
/** Points this close, in seconds, are a jump rather than a movement. */
const JUMP_SECONDS = 0.01;
/** A video element shows a picture later than its clock says, but not by more. */
const LATE_SECONDS = 0.25;

/** Validate source-relative motion without silently sorting or dropping points. */
export function cropKeyframesError(
  points: readonly CropKeyframe[] | undefined,
  duration: number,
): string | undefined {
  if (points === undefined) return;
  if (!Array.isArray(points)) return "Focus points must be a list.";
  if (points.length > MAX_CROP_KEYFRAMES)
    return `Use up to ${MAX_CROP_KEYFRAMES} focus points per track. Remove a point before adding another.`;
  if (!Number.isFinite(duration) || duration <= 0)
    return "Focus points need a valid source duration.";
  for (let index = 0; index < points.length; index++) {
    const point = points[index];
    if (
      !point ||
      !Number.isFinite(point.time) ||
      point.time < 0 ||
      point.time > duration
    )
      return "Focus point times must be within the source video.";
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      point.x < 0 ||
      point.x > 100 ||
      point.y < 0 ||
      point.y > 100
    )
      return "Focus point positions must be between 0 and 100%.";
    if (index > 0 && point.time <= points[index - 1].time)
      return "Focus point times must be unique and in increasing order.";
  }
}

type Focus = Pick<VisualSettings, "cropX" | "cropY" | "cropKeyframes"> &
  Pictures;

/** Smoothly sample a complete track at absolute source time, holding its ends. */
export function cropFocusAtTime(
  settings: Focus,
  sourceTime: number,
): { x: number; y: number } {
  const points = settings.cropKeyframes;
  if (!points?.length || !Number.isFinite(sourceTime))
    return { x: settings.cropX, y: settings.cropY ?? 50 };
  return positionAt(points, sourceTime, settings);
}

/**
 * The time to sample a track at for the picture that is on screen. A crop that
 * jumps with a camera cut has to wait for the first picture after it, and must
 * not come after it either.
 */
export function focusTime(
  points: Timed | undefined,
  time: number,
  /** When this picture begins, if that is known. */
  pictureTime = time,
): number {
  let shown = Math.max(time, pictureTime);
  if (!points || shown === pictureTime) return shown;
  for (let index = pointBefore(points, time) + 1; index > 0; index--) {
    const before = points[index - 1];
    const after = points[index];
    if (!after) continue;
    if (after.time <= pictureTime || time - after.time > LATE_SECONDS) break;
    if (after.time - before.time < JUMP_SECONDS) shown = before.time;
  }
  return shown;
}

type Timed = readonly { time: number }[];
/** The index of the last point that is not after this time, or -1. */
export function pointBefore(points: Timed, time: number): number {
  let left = -1;
  let right = points.length;
  while (right - left > 1) {
    const middle = (left + right) >> 1;
    if (points[middle].time <= time) left = middle;
    else right = middle;
  }
  return left;
}

/**
 * Where a movement through these points is. It passes points on its way without
 * stopping there, but never goes further than any of them. From one picture to
 * another it jumps.
 */
export function positionAt(
  points: readonly CropKeyframe[],
  time: number,
  pictures: Pictures = {},
): { x: number; y: number } {
  const first = points[0];
  const last = points[points.length - 1];
  if (time <= first.time) return { x: first.x, y: first.y };
  if (time >= last.time) return { x: last.x, y: last.y };

  const left = pointBefore(points, time);
  const start = points[left];
  const end = points[left + 1];
  if (areApart(pictures, start.x, end.x)) return { x: start.x, y: start.y };
  const seconds = end.time - start.time;
  const t = (time - start.time) / seconds;
  const smooth = t * t * (3 - 2 * t);
  const leaving = t * (1 - t) * (1 - t) * seconds;
  const arriving = t * t * (t - 1) * seconds;
  const along = (axis: "x" | "y") =>
    start[axis] +
    (end[axis] - start[axis]) * smooth +
    speedAt(points, left, axis, pictures) * leaving +
    speedAt(points, left + 1, axis, pictures) * arriving;
  return { x: along("x"), y: along("y") };
}

/** Per second. Stands still at both ends, at turning points and at cuts. */
function speedAt(
  points: readonly CropKeyframe[],
  index: number,
  axis: "x" | "y",
  pictures: Pictures,
): number {
  if (index === 0 || index === points.length - 1) return 0;
  const [before, point, after] = points.slice(index - 1, index + 2);
  const arriving = point.time - before.time;
  const leaving = after.time - point.time;
  if (Math.min(arriving, leaving) < JUMP_SECONDS) return 0;
  if ([before, after].some(({ x }) => areApart(pictures, x, point.x))) return 0;
  const from = (point[axis] - before[axis]) / arriving;
  const to = (after[axis] - point[axis]) / leaving;
  if (from * to <= 0) return 0;
  // This mean keeps the curve between its points (Fritsch and Butland, 1984).
  return (
    (3 * (arriving + leaving)) /
    ((2 * leaving + arriving) / from + (leaving + 2 * arriving) / to)
  );
}

/** Faces are above the middle of a tall video, in percent of its height. */
export const HEAD_HEIGHT = 30;
/**
 * The same for the wide half that a video keeps beside a picture. It crops the
 * height of tall videos, which nobody had a reason to aim at in a full frame.
 */
export function halfFocusAtTime(
  settings: Focus,
  sourceTime: number,
): { x: number; y: number } {
  const focus = cropFocusAtTime(settings, sourceTime);
  const aimed = settings.cropY !== undefined || settings.cropKeyframes?.length;
  return aimed ? focus : { ...focus, y: HEAD_HEIGHT };
}

/** One change of a crop: a point, or two of them where it jumps. */
export type FocusStep = { from?: CropKeyframe; to: CropKeyframe };

/** Focus points the way somebody sees them, in their order. */
export function focusSteps(points: readonly CropKeyframe[]): FocusStep[] {
  const steps: FocusStep[] = [];
  for (const point of points) {
    const last = steps.at(-1);
    if (last && !last.from && point.time - last.to.time < JUMP_SECONDS)
      steps[steps.length - 1] = { from: last.to, to: point };
    else steps.push({ to: point });
  }
  return steps;
}

/**
 * The points between which a crop stands still around this time, by their first
 * and last index. A point at exactly this time is meant on its own.
 */
export function stillStretch(
  points: readonly CropKeyframe[],
  time: number,
): [first: number, last: number] | undefined {
  let first = pointBefore(points, time);
  let last = first + 1;
  const same = (a?: CropKeyframe, b?: CropKeyframe) =>
    !!a && !!b && a.x === b.x && a.y === b.y;
  if (points[first]?.time === time || !same(points[first], points[last]))
    return;
  while (same(points[first - 1], points[first])) first--;
  while (same(points[last], points[last + 1])) last++;
  return [first, last];
}

/**
 * The time to use for a point at the playhead. Restored projects can have finer
 * timing than new points, and those must be edited at their exact time.
 */
export function focusPointTime(
  points: readonly CropKeyframe[],
  time: number,
  duration: number,
): number {
  return (
    points.find((point) => point.time === time)?.time ??
    Math.min(duration, Math.max(0, Math.round(time * 1000) / 1000))
  );
}

/** Replace an exact source-time point or insert one without changing old data. */
export function upsertCropKeyframe(
  points: readonly CropKeyframe[] | undefined,
  point: CropKeyframe,
  duration: number,
): CropKeyframe[] {
  const error =
    cropKeyframesError(points, duration) ??
    cropKeyframesError([point], duration);
  if (error) throw new Error(error);
  const current = points ?? [];
  const existing = current.findIndex((entry) => entry.time === point.time);
  const next = [...current];
  const copy = { time: point.time, x: point.x, y: point.y };
  if (existing >= 0) next[existing] = copy;
  else {
    if (current.length >= MAX_CROP_KEYFRAMES)
      throw new Error(
        `Use up to ${MAX_CROP_KEYFRAMES} focus points per track. Remove a point before adding another.`,
      );
    const after = current.findIndex((entry) => entry.time > point.time);
    next.splice(after < 0 ? next.length : after, 0, copy);
  }
  return next;
}
