import {
  cropFocusAtTime,
  focusPointTime,
  upsertCropKeyframe,
} from "./crop-motion";
import { frameRect, SPLIT_FOCUS, splitPanels, zoomFrameRect } from "./framing";
import { motionZoom } from "./motion";
import { ASPECTS, type Clip, type Project, type VisualSettings } from "./types";

type Point = { x: number; y: number };
/** The frame on screen, and which half of a split screen is meant. */
export type FrameMoment = { time: number; clip?: Clip; panel?: 0 | 1 };

/** Zoom limits, in percent. */
const MIN_ZOOM = 100;
const MAX_ZOOM = 300;
/** Any size works: positions are shares of the frame, not pixels. */
const HEIGHT = 1000;
const frameSize = (project: Project) => ({
  width: HEIGHT * ASPECTS[project.aspect],
  height: HEIGHT,
});
const share = (value: number) =>
  Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;

/** The half of a split screen under a point, given as shares of the frame. */
export function panelAt(project: Project, point: Point): 0 | 1 {
  const { width, height } = frameSize(project);
  const [first] = splitPanels(width, height);
  return point.x * width < first.width && point.y * height < first.height
    ? 0
    : 1;
}

/** What part of the source is visible, and how far it can still move. */
function crop(project: Project, { time, clip, panel = 0 }: FrameMoment) {
  const { width, height } = frameSize(project);
  const split = project.frameMode === "split";
  const area = split ? splitPanels(width, height)[panel] : { width, height };
  const focus = !split
    ? cropFocusAtTime(project, time)
    : panel === 0
      ? {
          x: project.splitX ?? SPLIT_FOCUS.x,
          y: project.splitY ?? SPLIT_FOCUS.y,
        }
      : {
          x: project.splitX2 ?? SPLIT_FOCUS.x2,
          y: project.splitY2 ?? SPLIT_FOCUS.y2,
        };
  const rect = frameRect(
    project.width,
    project.height,
    area.width,
    area.height,
    "fill",
    focus.x,
    focus.y,
    (project.cropZoom ?? MIN_ZOOM) / 100,
  );
  const range = clip ?? { start: 0, end: project.duration };
  const moving = zoomFrameRect(rect, motionZoom(project, time, range));
  return {
    focus,
    travel: { x: project.width - rect.sw, y: project.height - rect.sh },
    /** Source pixels passed by dragging across the whole frame. */
    reach: {
      x: moving.sw * (width / area.width),
      y: moving.sh * (height / area.height),
    },
  };
}

/** Whether dragging the picture can show another part of the video. */
export function canReframe(project: Project, moment: FrameMoment): boolean {
  if (project.demo || project.frameMode === "fit") return false;
  const { travel } = crop(project, moment);
  return travel.x >= 1 || travel.y >= 1;
}

/**
 * Settings after dragging the picture, so that what was grabbed stays under
 * the pointer. Clips that already follow focus points get one at this moment.
 */
export function movePicture(
  project: Project,
  moment: FrameMoment,
  by: Point,
): Partial<VisualSettings> {
  const { focus, travel, reach } = crop(project, moment);
  const along = (axis: "x" | "y") =>
    travel[axis] < 1
      ? focus[axis]
      : share(focus[axis] - ((by[axis] * reach[axis]) / travel[axis]) * 100);
  const x = along("x"),
    y = along("y");
  if (project.frameMode === "split")
    return moment.panel ? { splitX2: x, splitY2: y } : { splitX: x, splitY: y };
  const points = project.cropKeyframes ?? [];
  if (!points.length) return { cropX: x, cropY: y };
  const time = focusPointTime(points, moment.time, project.duration);
  return {
    cropKeyframes: upsertCropKeyframe(points, { time, x, y }, project.duration),
  };
}

export function zoomPicture(
  project: Project,
  factor: number,
): Partial<VisualSettings> {
  const zoom = Math.round((project.cropZoom ?? MIN_ZOOM) * factor);
  return { cropZoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)) };
}

/**
 * Roughly what short-video apps cover with their own buttons and text, in
 * percent of a vertical frame. It differs between apps and changes over time.
 */
export const SAFE_ZONE = { top: 12, right: 13, bottom: 20, left: 5.5 } as const;
/** How near text jumps to a line, in percent of the frame's height. */
const TEXT_SNAP = 1.4;

/**
 * Where dragged text lands: on the middle of the frame or just inside the safe
 * area when it is close, with the line to show for it.
 */
export function placeText(
  center: number,
  height: number,
  { vertical, min, max }: { vertical: boolean; min: number; max: number },
): { position: number; guide?: number } {
  const lines = [{ position: 50, guide: 50 }];
  if (vertical)
    lines.push(
      { position: SAFE_ZONE.top + height / 2, guide: SAFE_ZONE.top },
      {
        position: 100 - SAFE_ZONE.bottom - height / 2,
        guide: 100 - SAFE_ZONE.bottom,
      },
    );
  const near = lines.find(
    (line) =>
      Math.abs(line.position - center) < TEXT_SNAP &&
      line.position >= min &&
      line.position <= max,
  );
  return near
    ? { position: share(near.position), guide: near.guide }
    : { position: share(Math.max(min, Math.min(max, center))) };
}
