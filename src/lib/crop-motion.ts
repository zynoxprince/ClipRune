import type { CropKeyframe, VisualSettings } from "./types";

export const MAX_CROP_KEYFRAMES = 200;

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

/** Smoothly sample a complete track at absolute source time, holding its ends. */
export function cropFocusAtTime(
  settings: Pick<VisualSettings, "cropX" | "cropY" | "cropKeyframes">,
  sourceTime: number,
): { x: number; y: number } {
  const points = settings.cropKeyframes;
  if (!points?.length || !Number.isFinite(sourceTime))
    return { x: settings.cropX, y: settings.cropY ?? 50 };
  const first = points[0];
  const last = points[points.length - 1];
  if (sourceTime <= first.time) return { x: first.x, y: first.y };
  if (sourceTime >= last.time) return { x: last.x, y: last.y };

  let left = 0;
  let right = points.length - 1;
  while (right - left > 1) {
    const middle = Math.floor((left + right) / 2);
    if (points[middle].time <= sourceTime) left = middle;
    else right = middle;
  }
  const start = points[left];
  const end = points[right];
  const t = (sourceTime - start.time) / (end.time - start.time);
  const smooth = t * t * (3 - 2 * t);
  return {
    x: start.x + (end.x - start.x) * smooth,
    y: start.y + (end.y - start.y) * smooth,
  };
}

/** Faces are above the middle of a tall video, in percent of its height. */
export const HEAD_HEIGHT = 30;
/**
 * The same for the wide half that a video keeps beside a picture. It crops the
 * height of tall videos, which nobody had a reason to aim at in a full frame.
 */
export function halfFocusAtTime(
  settings: Pick<VisualSettings, "cropX" | "cropY" | "cropKeyframes">,
  sourceTime: number,
): { x: number; y: number } {
  const focus = cropFocusAtTime(settings, sourceTime);
  const aimed = settings.cropY !== undefined || settings.cropKeyframes?.length;
  return aimed ? focus : { ...focus, y: HEAD_HEIGHT };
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
