import type { Clip, Project } from "./types";

export type TimelineView = { start: number; end: number };
/** The closest zoom: about 40 pixels per spoken word on a small screen. */
const MIN_VIEW_SECONDS = 4;
const TICK_STEPS = [
  0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200,
];

const shortest = (duration: number) => Math.min(duration, MIN_VIEW_SECONDS);

/** Keep a view inside the video without changing its length unless it must. */
export function clampView(view: TimelineView, duration: number): TimelineView {
  const length = Math.min(
    duration,
    Math.max(shortest(duration), view.end - view.start),
  );
  const start = Math.max(0, Math.min(view.start, duration - length));
  return { start, end: start + length };
}

/** Zoom while the given moment stays where it is on screen. */
export function zoomView(
  view: TimelineView,
  factor: number,
  anchor: number,
  duration: number,
): TimelineView {
  const length = view.end - view.start;
  const next = Math.min(
    duration,
    Math.max(shortest(duration), length / factor),
  );
  const share = Math.max(0, Math.min(1, (anchor - view.start) / length));
  const start = anchor - share * next;
  return clampView({ start, end: start + next }, duration);
}

/** The clip with some room around it, so both of its edges can move outward. */
export function clipView(
  clip: Pick<Clip, "start" | "end">,
  duration: number,
): TimelineView {
  const room = Math.max(1.5, (clip.end - clip.start) * 0.2);
  return clampView(
    { start: clip.start - room, end: clip.end + room },
    duration,
  );
}

/** A clip narrower than this share of the view is too small to work on. */
const MIN_CLIP_SHARE = 0.12;
/** Show a newly chosen clip, changing the zoom only when that is needed. */
export function revealClip(
  view: TimelineView,
  clip: Pick<Clip, "start" | "end">,
  duration: number,
): TimelineView {
  const visible = clip.start >= view.start && clip.end <= view.end;
  const share = (clip.end - clip.start) / (view.end - view.start);
  return visible && share >= MIN_CLIP_SHARE ? view : clipView(clip, duration);
}

/** Turn the page when the playhead leaves the visible part. */
export function followView(
  view: TimelineView,
  time: number,
  duration: number,
): TimelineView {
  if (time >= view.start && time <= view.end) return view;
  const length = view.end - view.start;
  // Leave a little of the previous page in sight.
  const start = time - length * 0.1;
  return clampView({ start, end: start + length }, duration);
}

export const isWholeView = (view: TimelineView, duration: number) =>
  view.start <= 0.001 && view.end >= duration - 0.001;

/** Round times for ruler labels, spaced at least `minGap` pixels apart. */
export function rulerTicks(
  view: TimelineView,
  width: number,
  minGap = 64,
): { step: number; times: number[] } {
  const length = view.end - view.start;
  if (length <= 0 || width <= 0) return { step: 0, times: [] };
  const wanted = (length * minGap) / width;
  const step =
    TICK_STEPS.find((candidate) => candidate >= wanted) ??
    Math.ceil(wanted / 3600) * 3600;
  const times: number[] = [];
  for (let i = Math.ceil(view.start / step - 1e-9); i * step <= view.end; i++)
    times.push(i * step);
  return { step, times };
}

/** Moments worth landing on when an edge is dragged: speech and other clips. */
export function snapTargets(
  project: Pick<Project, "cues" | "clips" | "duration" | "words" | "parts">,
  clipId: string,
  playhead: number,
): number[] {
  const moments = [0, project.duration, playhead];
  for (const { start } of project.parts ?? []) moments.push(start);
  for (const { start, end } of project.cues) moments.push(start, end);
  for (const { start, end } of project.words ?? []) moments.push(start, end);
  for (const clip of project.clips)
    if (clip.id !== clipId) moments.push(clip.start, clip.end);
  return moments;
}
export function snapTime(
  time: number,
  targets: readonly number[],
  tolerance: number,
): number {
  let best = time;
  let distance = tolerance;
  for (const target of targets) {
    const away = Math.abs(target - time);
    if (away <= distance) {
      best = target;
      distance = away;
    }
  }
  return best;
}

/** The same for something that is moved as a whole and can snap at both ends. */
export function snapStart(
  start: number,
  size: number,
  targets: readonly number[],
  tolerance: number,
): number {
  const byStart = snapTime(start, targets, tolerance);
  return byStart !== start
    ? byStart
    : snapTime(start + size, targets, tolerance) - size;
}

export const MIN_CLIP_SECONDS = 0.2;
/** A clip edge that keeps the clip valid, rounded like the number fields. */
export function clipEdge(
  clip: Pick<Clip, "start" | "end">,
  edge: "start" | "end",
  time: number,
  duration: number,
): number {
  const limited =
    edge === "start"
      ? Math.min(time, clip.end - MIN_CLIP_SECONDS)
      : Math.max(time, clip.start + MIN_CLIP_SECONDS);
  // Rounding must not push an edge past the end of the source.
  return Math.max(0, Math.min(duration, Math.round(limited * 1000) / 1000));
}

/** Shift a clip along the source without changing its length. */
export function moveRange(
  clip: Pick<Clip, "start" | "end">,
  start: number,
  duration: number,
): { start: number; end: number } {
  const length = clip.end - clip.start;
  const from = Math.max(0, Math.min(duration - length, start));
  const rounded = Math.round(from * 1000) / 1000;
  return { start: rounded, end: Math.min(duration, rounded + length) };
}

const unit = (value: number) => String(Math.round(value * 1000) / 1000);
/**
 * SVG outline of the audio level around a centre line. Horizontal units are
 * seconds, so zooming only changes the viewBox and never rebuilds the path.
 */
export function waveformPath(
  { peaks, duration }: { peaks: readonly number[]; duration: number },
  center: number,
  reach: number,
): string {
  const step = duration / peaks.length;
  const edge = (side: 1 | -1) =>
    peaks.map((peak, index) => {
      // Silence keeps a hairline, so it still reads as recorded audio.
      const height = Math.max(0.5, peak * reach);
      return `${unit((index + 0.5) * step)} ${unit(center + side * height)}`;
    });
  return `M${[...edge(-1), ...edge(1).reverse()].join("L")}Z`;
}
/** SVG boxes for time ranges, in the same units. */
export function rangesPath(
  ranges: readonly { start: number; end: number }[],
  top: number,
  height: number,
): string {
  return ranges
    .map(
      ({ start, end }) =>
        `M${unit(start)} ${top}H${unit(end)}V${top + height}H${unit(start)}Z`,
    )
    .join("");
}
