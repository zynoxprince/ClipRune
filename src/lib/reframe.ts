import { applyAppearance, projectForClip } from "./appearance";
import { captionSeam, cutawayCrop, type ShownCutaway } from "./broll-render";
import {
  cropFocusAtTime,
  focusPointTime,
  halfFocusAtTime,
  stillStretch,
  upsertCropKeyframe,
} from "./crop-motion";
import { frameRect, splitPanels, zoomFrameRect } from "./framing";
import { motionZoom } from "./motion";
import { cardSize, pictureArea } from "./picture-area";
import {
  aimPart,
  closeness,
  isShared,
  mapParts,
  SPLIT_KEYS,
  splitPlaces,
  standing,
  standingView,
} from "./split-view";
import {
  ASPECTS,
  type Aspect,
  type Broll,
  type Clip,
  type Project,
  type SplitPart,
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

/** Which view of a split screen is meant. Somebody alone has only one. */
const viewOf = (project: Project, { time, panel = 0, half }: FrameMoment) =>
  isShared(project, time) ? (half ? 1 : panel) : 0;

/** What part of the source is visible, and how far it can still move. */
function crop(project: Project, moment: FrameMoment) {
  const { time, clip, half } = moment;
  const { width, height } = frameSize(project);
  const view =
    project.frameMode === "split"
      ? splitPlaces(project, time, width, height)[viewOf(project, moment)]
      : undefined;
  const area = half
    ? splitPanels(width, height)[1]
    : (view?.place ?? pictureArea(project, width, height));
  const focus =
    view?.focus ?? (half ? halfFocusAtTime : cropFocusAtTime)(project, time);
  const rect = frameRect(
    project.width,
    project.height,
    area.width,
    area.height,
    "fill",
    focus.x,
    focus.y,
    view?.zoom ?? (project.cropZoom ?? MIN_ZOOM) / 100,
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
  if (project.frameMode === "split") {
    const view = viewOf(project, moment);
    const track = project.splitKeyframes;
    if (track?.length)
      return { splitKeyframes: aimPart(track, moment.time, view, { x, y }) };
    return view ? { splitX2: x, splitY2: y } : { splitX: x, splitY: y };
  }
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
/** Whether captions have to stay between the two halves of the frame. */
export function captionsFixed(
  project: Project,
  cutaway: ShownCutaway | undefined,
  time: number,
) {
  const { width, height } = frameSize(project);
  return captionSeam(project, cutaway, time, width, height) !== undefined;
}

/** Settings after zooming the picture, or only the panel under the pointer. */
export function zoomPicture(
  project: Project,
  factor: number,
  panel: 0 | 1 = 0,
): Partial<VisualSettings> {
  if (project.frameMode === "split" && !project.splitKeyframes?.length)
    return zoomPanel(project, panel, panelZoom(project, panel) * factor);
  const zoom = Math.round((project.cropZoom ?? MIN_ZOOM) * factor);
  return { cropZoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom)) };
}

/** Zoom limits for one panel of a split screen, in percent. */
export const PANEL_ZOOM = { min: MIN_ZOOM, max: 400 } as const;
/** How big one panel shows its part of the video, in percent. */
export const panelZoom = (project: Project, panel: 0 | 1): number =>
  Math.round(100 * closeness(project, standingView(project)[panel]));
/** Zooms one panel and keeps what is in its middle there. */
export function zoomPanel(
  project: Project,
  panel: 0 | 1,
  percent: number,
): Partial<VisualSettings> {
  const { width, height } = frameSize(project);
  const { min, max } = PANEL_ZOOM;
  const zoom =
    (100 * Math.max(min, Math.min(max, percent))) /
    (project.cropZoom ?? MIN_ZOOM);
  const view = standingView(project);
  const part = { ...view[panel], zoom: Math.round(zoom * 100) / 100 };
  const { x, y } = aimedIn(project, splitPanels(width, height)[panel], [
    closeness(project, view[panel]),
    closeness(project, part),
  ])(part);
  return panel
    ? { splitX2: x, splitY2: y, splitZoom2: part.zoom }
    : { splitX: x, splitY: y, splitZoom: part.zoom };
}

/** Both panels stay where they are at this moment, to be aimed by hand. */
export function stopFollowing(
  project: Project,
  time: number,
): Partial<VisualSettings> {
  const track = project.splitKeyframes ?? [];
  const away = (point: { time: number }) => Math.abs(point.time - time);
  const shared = track
    .filter(({ parts }) => parts.length === 2)
    .sort((a, b) => away(a) - away(b));
  const at = isShared(project, time) ? time : (shared[0]?.time ?? time);
  const [first, second] = splitPlaces(project, at, 1, 1);
  return {
    splitKeyframes: [],
    ...(second && standing([first.focus, second.focus])),
  };
}

/** Settings that aim the picture, instead of saying how it looks. */
const AIMS: ReadonlySet<string> = new Set<keyof VisualSettings>([
  "cropX",
  "cropY",
  "cropKeyframes",
  ...SPLIT_KEYS,
]);
export const isAim = (changes: Partial<VisualSettings>): boolean =>
  Object.keys(changes).some((key) => AIMS.has(key));

/** Lets the views of one clip, or of all clips, change places. */
export function swapViews(project: Project, clipId?: string): Project {
  const swapped = (settings: Project): Partial<VisualSettings> => {
    const [first, second] = standingView(settings);
    const { splitKeyframes: track } = settings;
    return {
      ...standing([second, first]),
      ...(track?.length && {
        splitKeyframes: mapParts(
          track,
          (_, index, parts) => parts[parts.length - 1 - index]!,
        ),
      }),
    };
  };
  const clips = project.clips.map((clip) => {
    const own = SPLIT_KEYS.some((key) => clip.appearance?.[key] !== undefined);
    if (clipId ? clip.id !== clipId : !own) return clip;
    const changes = swapped(projectForClip(project, clip));
    return { ...clip, appearance: { ...clip.appearance, ...changes } };
  });
  return { ...project, ...(!clipId && swapped(project)), clips };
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
  const { width, height } = frameSize(project);
  if (project.frameMode === "split") {
    const again = (part: SplitPart, _: number, all: readonly SplitPart[]) =>
      aimedIn(
        project,
        all.length === 2 ? splitPanels(width, height)[0] : { width, height },
        [closeness(project, part), closeness({ cropZoom: zoom }, part)],
      )(part);
    const view = standingView(project);
    const { splitKeyframes: track } = project;
    return {
      ...changed(
        standing(view),
        standing([again(view[0], 0, view), again(view[1], 1, view)]),
      ),
      ...(track?.length && { splitKeyframes: mapParts(track, again) }),
    };
  }
  const { cropX, cropY = 50, cropKeyframes } = project;
  const again = aimedIn(project, pictureArea(project, width, height), [
    (project.cropZoom ?? MIN_ZOOM) / 100,
    zoom / 100,
  ]);
  const { x, y } = again({ x: cropX, y: cropY });
  return {
    ...changed({ cropX, cropY }, { cropX: x, cropY: y }),
    ...(cropKeyframes?.length && { cropKeyframes: cropKeyframes.map(again) }),
  };
}
/** What is different in the second one. */
const changed = <T extends object>(before: T, after: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => value !== before[key as keyof T],
    ),
  ) as Partial<T>;

/** Moves a focus so that a view keeps its middle when it is zoomed. */
function aimedIn(
  project: Project,
  area: { width: number; height: number },
  [before, after]: readonly [number, number],
) {
  const visible = (zoom: number) =>
    frameRect(
      project.width,
      project.height,
      area.width,
      area.height,
      "fill",
      50,
      50,
      zoom,
    );
  const [was, is] = [visible(before), visible(after)];
  const x = aimedAlong(project.width, was.sw, is.sw);
  const y = aimedAlong(project.height, was.sh, is.sh);
  return <T extends Point>(focus: T): T => ({
    ...focus,
    x: x(focus.x),
    y: y(focus.y),
  });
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
/** Where something can go, with the line to show once it is there. */
type SnapLine = { position: number; guide: number };
function snapTo(
  lines: readonly SnapLine[],
  center: number,
  { near, min, max }: { near: number; min: number; max: number },
): { position: number; guide?: number } {
  const line = lines.find(
    ({ position }) =>
      Math.abs(position - center) < near && position >= min && position <= max,
  );
  return line
    ? { position: share(line.position), guide: line.guide }
    : { position: share(Math.max(min, Math.min(max, center))) };
}

/**
 * Where dragged text lands: on the middle of the frame or just inside the safe
 * area when it is close, with the line to show for it.
 */
export function placeText(
  center: number,
  height: number,
  { vertical, min, max }: { vertical: boolean; min: number; max: number },
): { position: number; guide?: number } {
  const lines: SnapLine[] = [{ position: 50, guide: 50 }];
  if (vertical)
    lines.push(
      { position: SAFE_ZONE.top + height / 2, guide: SAFE_ZONE.top },
      {
        position: 100 - SAFE_ZONE.bottom - height / 2,
        guide: 100 - SAFE_ZONE.bottom,
      },
    );
  return snapTo(lines, center, { near: TEXT_SNAP, min, max });
}

/** The lines on which something that can go anywhere has landed, in percent. */
export type Guides = { x?: number; y?: number };
/**
 * The same for a text that can go anywhere. Everything is in percent: where its
 * middle is, and how much of the frame it covers.
 */
export function placeAnywhere(
  { x, y }: Point,
  { width, height }: { width: number; height: number },
  aspect: Aspect,
): Point & { guides: Guides } {
  const vertical = aspect === "9:16";
  const lines: SnapLine[] = [{ position: 50, guide: 50 }];
  if (vertical)
    lines.push(
      { position: SAFE_ZONE.left + width / 2, guide: SAFE_ZONE.left },
      {
        position: 100 - SAFE_ZONE.right - width / 2,
        guide: 100 - SAFE_ZONE.right,
      },
    );
  const limits = { min: 0, max: 100 };
  const across = snapTo(lines, x, {
    // As near as up and down, on the screen.
    near: TEXT_SNAP / ASPECTS[aspect],
    ...limits,
  });
  const down = placeText(y, height, { vertical, ...limits });
  return {
    x: across.position,
    y: down.position,
    guides: { x: across.guide, y: down.guide },
  };
}
