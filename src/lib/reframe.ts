import { applyAppearance, projectForClip } from "./appearance";
import { captionSeam, cutawayCrop, type ShownCutaway } from "./broll-render";
import {
  cropFocusAtTime,
  focusPointTime,
  halfFocusAtTime,
  stillStretch,
  upsertCropKeyframe,
} from "./crop-motion";
import { frameRect, SPLIT_FOCUS, splitPanels, zoomFrameRect } from "./framing";
import { motionZoom } from "./motion";
import { cardSize, pictureArea } from "./picture-area";
import {
  ASPECTS,
  type Broll,
  type Clip,
  type Project,
  type VisualSettings,
} from "./types";

type Point = { x: number; y: number };
/** The frame on screen, and which half of a split screen is meant. */
export type FrameMoment = {
  time: number;
  clip?: Clip;
  panel?: 0 | 1;
  /** A picture has the first half of the frame. */
  half?: boolean;
};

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
/**
 * A focus in percent after dragging by a share of the frame, so that what was
 * grabbed stays under the pointer.
 */
const aim = (
  focus: number,
  by: number,
  {
    travel,
    reach,
  }: {
    /** Pixels by which the visible part can move. */
    travel: number;
    /** Pixels passed by dragging across the whole frame. */
    reach: number;
  },
) => (travel < 1 ? focus : share(focus - ((by * reach) / travel) * 100));

/** The half of a split screen under a point, given as shares of the frame. */
export function panelAt(project: Project, point: Point): 0 | 1 {
  const { width, height } = frameSize(project);
  const [first] = splitPanels(width, height);
  return point.x * width < first.width && point.y * height < first.height
    ? 0
    : 1;
}

/** Areas are in whole pixels, so this share of a picture can be cut off. */
const ROUNDING = 0.005;
const beyond = (all: number, seen: number) =>
  all - seen < all * ROUNDING ? 0 : all - seen;

/** What part of the source is visible, and how far it can still move. */
function crop(project: Project, { time, clip, panel = 0, half }: FrameMoment) {
  const { width, height } = frameSize(project);
  const split = project.frameMode === "split";
  const area =
    split || half
      ? splitPanels(width, height)[half ? 1 : panel]
      : pictureArea(project, width, height);
  const focus = !split
    ? (half ? halfFocusAtTime : cropFocusAtTime)(project, time)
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
    travel: {
      x: beyond(project.width, rect.sw),
      y: beyond(project.height, rect.sh),
    },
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
 * the pointer. Where a crop stands still between focus points, all of that
 * stretch moves; a crop that is on its way gets a point at this moment.
 */
export function movePicture(
  project: Project,
  moment: FrameMoment,
  by: Point,
): Partial<VisualSettings> {
  const { focus, travel, reach } = crop(project, moment);
  const x = aim(focus.x, by.x, { travel: travel.x, reach: reach.x }),
    y = aim(focus.y, by.y, { travel: travel.y, reach: reach.y });
  if (project.frameMode === "split")
    return moment.panel ? { splitX2: x, splitY2: y } : { splitX: x, splitY: y };
  const points = project.cropKeyframes ?? [];
  if (!points.length) return { cropX: x, cropY: y };
  const still = stillStretch(points, moment.time);
  if (still)
    return {
      cropKeyframes: points.map((point, index) =>
        index >= still[0] && index <= still[1] ? { ...point, x, y } : point,
      ),
    };
  const time = focusPointTime(points, moment.time, project.duration);
  return {
    cropKeyframes: upsertCropKeyframe(points, { time, x, y }, project.duration),
  };
}

/** Where a card is and how far it can go, in percent of the frame's height. */
export function cardPlace(project: Project) {
  const { width, height } = frameSize(project);
  const card = pictureArea(project, width, height);
  const share = (pixels: number) => (pixels / height) * 100;
  return {
    middle: share(card.y + card.height / 2),
    height: share(card.height),
    min: share(card.height / 2),
    max: share(height - card.height / 2),
  };
}

/** A card that somebody puts somewhere keeps its size, whatever moves later. */
export const moveCard = (
  project: Project,
  cardPosition: number,
): Partial<VisualSettings> => ({ cardPosition, cardSize: cardSize(project) });

/** Which part of a cutaway is seen after dragging it. */
export function moveCutaway(
  project: Project,
  cutaway: ShownCutaway,
  time: number,
  by: Point,
): Pick<Broll, "x" | "y"> {
  const { width, height } = frameSize(project);
  const { item, image } = cutaway;
  const { area, whole, crop } = cutawayCrop(cutaway, time, width, height);
  return {
    x: aim(item.x ?? 50, by.x, {
      travel: image.width - whole.sw,
      reach: crop.sw * (width / area.width),
    }),
    y: aim(item.y ?? 50, by.y, {
      travel: image.height - whole.sh,
      reach: crop.sh * (height / area.height),
    }),
  };
}
/** The direction in which a cutaway has more to show than what is in view. */
export function cutawayAxis(
  project: Project,
  cutaway: ShownCutaway,
): "x" | "y" | undefined {
  if (cutaway.item.fit === "contain") return;
  const { width, height } = frameSize(project);
  const { image } = cutaway;
  const { whole } = cutawayCrop(cutaway, 0, width, height);
  if (image.width - whole.sw >= 1) return "x";
  return image.height - whole.sh >= 1 ? "y" : undefined;
}
/** Whether captions have to stay between a picture and the video below it. */
export function captionsFixed(project: Project, cutaway?: ShownCutaway) {
  const { width, height } = frameSize(project);
  return captionSeam(project, cutaway, width, height) !== undefined;
}

export function zoomPicture(
  project: Project,
  factor: number,
): Partial<VisualSettings> {
  const zoom = Math.round((project.cropZoom ?? MIN_ZOOM) * factor);
  return { cropZoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)) };
}

/**
 * Zooms one clip, or all of them, and keeps what is in the middle of the
 * picture there, wherever a crop goes.
 */
export function zoomTo(
  project: Project,
  cropZoom: number,
  clipId?: string,
): Project {
  const chosen = project.clips.find(({ id }) => id === clipId);
  if (chosen) {
    const aims = aimAgain(projectForClip(project, chosen), cropZoom);
    return applyAppearance(project, { cropZoom, ...aims }, chosen.id);
  }
  const next = applyAppearance(project, { cropZoom });
  return {
    ...next,
    ...aimAgain(project, cropZoom),
    clips: next.clips.map((clip, index) => {
      const own: Partial<VisualSettings> = clip.appearance ?? {};
      const was = projectForClip(project, project.clips[index]);
      // Whatever a clip does not decide for itself comes from the project.
      const aims = Object.entries(aimAgain(was, cropZoom)).filter(
        ([key]) => own[key as keyof VisualSettings] !== undefined,
      );
      return aims.length
        ? { ...clip, appearance: { ...own, ...Object.fromEntries(aims) } }
        : clip;
    }),
  };
}

/** The aims that have to change with the zoom, to look at the same as before. */
function aimAgain(project: Project, zoom: number): Partial<VisualSettings> {
  const {
    cropX,
    cropY = 50,
    cropKeyframes,
    splitX = SPLIT_FOCUS.x,
    splitY = SPLIT_FOCUS.y,
    splitX2 = SPLIT_FOCUS.x2,
    splitY2 = SPLIT_FOCUS.y2,
  } = project;
  const { width, height } = frameSize(project);
  const split = project.frameMode === "split";
  const area = split
    ? splitPanels(width, height)[0]
    : pictureArea(project, width, height);
  const visible = (percent = MIN_ZOOM) =>
    frameRect(
      project.width,
      project.height,
      area.width,
      area.height,
      "fill",
      50,
      50,
      percent / 100,
    );
  const [before, after] = [visible(project.cropZoom), visible(zoom)];
  const x = aimedAlong(project.width, before.sw, after.sw);
  const y = aimedAlong(project.height, before.sh, after.sh);
  const aims: { [aim: string]: [now: number, next: number] } = split
    ? {
        splitX: [splitX, x(splitX)],
        splitY: [splitY, y(splitY)],
        splitX2: [splitX2, x(splitX2)],
        splitY2: [splitY2, y(splitY2)],
      }
    : { cropX: [cropX, x(cropX)], cropY: [cropY, y(cropY)] };
  return {
    ...Object.fromEntries(
      Object.entries(aims).flatMap(([aim, [now, next]]) =>
        now === next ? [] : [[aim, next]],
      ),
    ),
    ...(!split &&
      cropKeyframes?.length && {
        cropKeyframes: cropKeyframes.map((point) => ({
          ...point,
          x: x(point.x),
          y: y(point.y),
        })),
      }),
  };
}
/** Up to here, in percent, a crop may only stand where it has to. */
const AT_AN_EDGE = 5;
/**
 * Turns the position of a crop into that of a bigger or smaller one around the
 * same middle. At an edge, what matters is rather there than in the middle.
 */
function aimedAlong(all: number, before: number, after: number) {
  return (percent: number) => {
    // Without any way to go, a position says nothing.
    if (all - before < 1 || all - after < 1) return percent;
    const middle = before / 2 + ((all - before) * percent) / 100;
    const same = ((middle - after / 2) / (all - after)) * 100;
    const inside = Math.min(1, Math.min(percent, 100 - percent) / AT_AN_EDGE);
    const next =
      percent + (Math.max(0, Math.min(100, same)) - percent) * inside;
    return Math.round(next * 100) / 100;
  };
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
