import {
  applyAppearance,
  projectForClip,
  withoutOwnSettings,
  type SettingsKind,
} from "./appearance";
import {
  captionSeam,
  cutawayArea,
  cutawayCrop,
  type ShownCutaway,
} from "./broll-render";
import {
  cropFocusAtTime,
  focusPointTime,
  positionAt,
  stillStretch,
  upsertCropKeyframe,
} from "./crop-motion";
import { SAFE_ZONE, zoomFrameRect } from "./framing";
import { motionZoom } from "./motion";
import { cardSize, croppedPictures, pictureArea } from "./picture-area";
import {
  cropRect,
  keepMiddle,
  moveWithin,
  pictureSpan,
  type Pictures,
  type Shown,
} from "./pictures";
import { movedAlong } from "./planned-tracks";
import { changeFrom, sceneAt, scenesOf, withScenes } from "./scenes";
import { dividedAt, firstShare, smallOne, splitPanels } from "./split-panels";
import {
  aimPart,
  closeness,
  isLone,
  isOwn,
  isShared,
  mainView,
  mapParts,
  panelsAt,
  ROOM_KEYS,
  SCENE_ZOOM,
  SPLIT_KEYS,
  splitViewAt,
  standing,
  standingView,
  videoPanel,
  viewIn,
  withoutAim,
  type OwnScene,
} from "./split-view";
import {
  ASPECTS,
  type Aspect,
  type Broll,
  type Clip,
  type CropKeyframe,
  type Project,
  type SplitPart,
  type Scene,
  type VisualSettings,
} from "./types";
import { ownZoom, viewsAt } from "./views";

type Point = { x: number; y: number };
/** The frame on screen, and which view of a split screen is meant. */
export type FrameMoment = {
  time: number;
  clip?: Clip;
  panel?: 0 | 1;
  /** A picture has a part of the frame. */
  half?: boolean;
};

/** Zoom limits, in percent. */
const MIN_ZOOM = 100;
const MAX_ZOOM = 300;
/** Any size works: positions are shares of the frame, not pixels. */
const HEIGHT = 1000;
export const frameSize = (project: Pick<Project, "aspect">) => ({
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

/** Both views of a split screen, or a picture and the video beside it. */
const panelsOf = (project: Project, time: number) => {
  const { width, height } = frameSize(project);
  return panelsAt(project, time, width, height);
};
/** The one of them under a point, given as shares of the frame. */
export function panelAt(project: Project, point: Point, time = 0): 0 | 1 {
  const { width, height } = frameSize(project);
  const panels = panelsOf(project, time);
  const inside = (panel: 0 | 1) => {
    const { x, y, width: wide, height: high } = panels[panel];
    const [left, top] = [point.x * width - x, point.y * height - y];
    return left >= 0 && top >= 0 && left < wide && top < high;
  };
  const top = smallOne(panels) ?? 0;
  return inside(top) ? top : top ? 0 : 1;
}

/** Areas are in whole pixels, so this share of a picture can be cut off. */
const ROUNDING = 0.005;
const beyond = (all: number, seen: number) =>
  all - seen < all * ROUNDING ? 0 : all - seen;

/** Which view of a split screen is meant. Somebody alone has only one. */
const viewOf = (project: Project, { time, panel = 0, half }: FrameMoment) =>
  isShared(project, time) ? (half ? videoPanel(project, time) : panel) : 0;

/** What part of the source is visible, and how far it can still move. */
function crop(project: Project, moment: FrameMoment) {
  const { time, clip, half } = moment;
  const { width, height } = frameSize(project);
  const beside =
    half && !isShared(project, time) ? panelsOf(project, time)[1] : undefined;
  const { x: left, y: top } = beside ?? { x: 0, y: 0 };
  const views = viewsAt(project, time, {
    ...(beside ?? { width, height }),
    half: !!beside,
  });
  const view = views[viewOf(project, moment)];
  const { place: area, focus, zoom, pictures } = view;
  const rect = cropRect(pictures, project, area, focus, zoom);
  const range = clip ?? { start: 0, end: project.duration };
  const moving = zoomFrameRect(
    rect,
    project.frameMode === "fit" ? 1 : motionZoom(project, time, range),
  );
  return {
    focus,
    pictures,
    /** Its middle, as shares of the frame. */
    middle: {
      x: (left + area.x + area.width / 2) / width,
      y: (top + area.y + area.height / 2) / height,
    },
    /** What is there, in pixels of the source. */
    seen: { x: rect.sx + rect.sw / 2, y: rect.sy + rect.sh / 2 },
    travel: {
      x: beyond(pictureSpan(pictures, project.width, focus.x).width, rect.sw),
      y: beyond(project.height, rect.sh),
    },
    /** Source pixels passed by dragging across the whole frame. */
    reach: {
      x: moving.sw * (width / area.width),
      y: moving.sh * (height / area.height),
    },
  };
}

/** In which directions a view can show another part of the video. */
export function waysToMove(project: Project, moment: FrameMoment) {
  if (project.demo) return { x: false, y: false };
  const { travel } = crop(project, moment);
  return { x: travel.x >= 1, y: travel.y >= 1 };
}
/** Whether dragging the picture can show another part of the video. */
export function canReframe(project: Project, moment: FrameMoment): boolean {
  const { x, y } = waysToMove(project, moment);
  return x || y;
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
  const { focus, pictures, travel, reach } = crop(project, moment);
  return aimAt(project, moment, {
    x: moveWithin(pictures, focus.x, (x) =>
      aim(x, by.x, { travel: travel.x, reach: reach.x }),
    ),
    y: aim(focus.y, by.y, { travel: travel.y, reach: reach.y }),
  });
}
/** Where the picture is aimed at some moment, */
export const aimOf = (project: Project, moment: FrameMoment): Point =>
  crop(project, moment).focus;
/** and what says which picture that is, in a video with two of them. */
export const picturesOf = (project: Project, moment: FrameMoment): Pictures =>
  crop(project, moment).pictures;
/** Settings that aim it there at this moment. */
export function aimAt(
  project: Project,
  moment: FrameMoment,
  { x, y }: Point,
): Partial<VisualSettings> {
  const scene = ownSceneAt(project, moment);
  if (scene) {
    const { points = [], time } = scene;
    return changeScene(project, scene, {
      // It stays where somebody puts it, unless it follows something.
      points:
        points.length > 1
          ? aimedAt(project, points, moment.time, { x, y })
          : [{ time, x, y }],
    });
  }
  if (project.frameMode === "split") {
    const view = viewOf(project, moment);
    const track = project.splitKeyframes;
    if (track?.length)
      return { splitKeyframes: aimPart(track, moment.time, view, { x, y }) };
    return view ? { splitX2: x, splitY2: y } : { splitX: x, splitY: y };
  }
  const points = project.cropKeyframes ?? [];
  return points.length
    ? { cropKeyframes: aimedAt(project, points, moment.time, { x, y }) }
    : { cropX: x, cropY: y };
}
/** Points that go through this place at this moment. */
function aimedAt(
  { duration }: Project,
  points: readonly CropKeyframe[],
  moment: number,
  { x, y }: Point,
): CropKeyframe[] {
  const still = stillStretch(points, moment);
  if (still)
    return points.map((point, index) =>
      index >= still[0] && index <= still[1] ? { ...point, x, y } : point,
    );
  const time = focusPointTime(points, moment, duration);
  return upsertCropKeyframe(points, { time, x, y }, duration);
}

/** The scene at this moment, if it decides how the view that is meant looks. */
export function ownSceneAt(
  project: Project,
  moment: FrameMoment,
): OwnScene | undefined {
  const scene = sceneAt(scenesOf(project), moment.time);
  if (isLone(scene)) return scene;
  return isOwn(scene) &&
    isShared(project, moment.time) &&
    viewIn(scene) === viewOf(project, moment)
    ? scene
    : undefined;
}
/** Gives one scene an aim or a zoom of its own, made by hand. */
const changeScene = (
  project: Project,
  scene: Scene,
  changes: Pick<Scene, "points" | "zoom">,
): Partial<VisualSettings> =>
  replaceScene(project, scene, (scene) => ({
    ...scene,
    ...changes,
    ...(changes.points && { follows: undefined }),
  }));
const replaceScene = (
  project: Project,
  { time }: Scene,
  change: (scene: Scene) => Scene,
): Partial<VisualSettings> =>
  withScenes(
    project,
    (scenesOf(project) ?? []).map((scene) =>
      scene.time === time ? change(scene) : scene,
    ),
  );
/** How close the view of a scene is, in percent of what fills its room. */
export function sceneZoom(project: Project, scene: OwnScene) {
  const { zoom, least, whole } = ownZoom(project, scene, frameSize(project));
  const all = Math.ceil(least * 100);
  return {
    zoom: Math.max(all, Math.round(zoom * 100)),
    /** All of the picture is seen up to here. */
    least: all,
    /** That is how it is rather seen than cut off. */
    whole,
  };
}
/** Zooms it, and keeps what is in its middle there. */
export function zoomScene(
  project: Project,
  scene: OwnScene,
  percent: number,
): Partial<VisualSettings> {
  const { min, max } = SCENE_ZOOM;
  const { least, whole } = sceneZoom(project, scene);
  // Where all of it is wanted, it is in every other shape as well.
  const zoom =
    isLone(scene) && percent <= least && (least < 100 || whole)
      ? min
      : Math.round(Math.max(least, Math.min(max, percent)) * 100) / 100;
  const next = changeScene(project, scene, { zoom });
  return { ...next, ...aimAgain(project, { ...project, ...next }) };
}
/** How many times closer something is worth another look. */
const CLOSER = { screen: 2, person: 1.35 };
/**
 * Looks closer from some moment on, at what is in the middle by then. While
 * both views of a split screen are seen, that is the screen if there is one,
 * and the other view stays as it is. Whatever a view follows goes on being
 * followed.
 */
export function zoomFrom(
  project: Project,
  time: number,
  range: { start: number },
  /** Which one of both views is meant. */
  panel?: 0 | 1,
): Partial<VisualSettings> {
  const before = sceneAt(scenesOf(project), time);
  const scene: OwnScene =
    isLone(before) ||
    (isOwn(before) && (panel === undefined || before.closer === panel))
      ? before
      : project.frameMode === "split"
        ? { time, closer: panel ?? mainView(project) }
        : { time, only: 0 };
  const { zoom, points = [], follows } = scene;
  const aimed = points.length > 0 && !follows;
  const scenes = changeFrom(
    scenesOf(project),
    time,
    {
      ...plainly(scene),
      ...(zoom !== undefined && { zoom }),
      ...(aimed && {
        points: [{ time, ...positionAt(points, time, project) }],
      }),
    },
    range,
  );
  return zoomScene(
    { ...project, ...withScenes(project, scenes) },
    sceneAt(scenes, time) as OwnScene,
    closerThan(project, scene),
  );
}
/**
 * The same at what is at some point of the frame, which comes to the middle.
 * Points are given as shares of the frame.
 */
export function zoomFromAt(
  project: Project,
  moment: FrameMoment,
  { x, y }: Point,
  range: { start: number },
): Partial<VisualSettings> {
  const { time, panel } = moment;
  const { middle, seen: before, reach } = crop(project, moment);
  const next = { ...project, ...zoomFrom(project, time, range, panel) };
  const { focus, pictures, travel, seen } = crop(next, moment);
  /** How far the picture has to move, in pixels of the source. */
  const by = {
    x: seen.x - before.x - (x - middle.x) * reach.x,
    y: seen.y - before.y - (y - middle.y) * reach.y,
  };
  return aimAt(next, moment, {
    x: moveWithin(pictures, focus.x, (focus) =>
      aim(focus, by.x, { travel: travel.x, reach: 1 }),
    ),
    y: aim(focus.y, by.y, { travel: travel.y, reach: 1 }),
  });
}
/** The zoom of a closer look, which is the usual one after a wider view. */
function closerThan(project: Project, scene: OwnScene) {
  const { zoom, whole } = sceneZoom(project, scene);
  const usual = usualZoom(project, scene);
  if (zoom < usual) return usual;
  return zoom * (whole ? CLOSER.screen : CLOSER.person);
}
/** The same scene, with its view as usual. */
const plainly = (scene: OwnScene) =>
  isLone(scene) ? { only: scene.only } : { closer: scene.closer };
const usualZoom = (project: Project, scene: OwnScene) =>
  sceneZoom(project, { time: scene.time, ...plainly(scene) } as OwnScene).zoom;
/** Whether a scene looks closer than its view does as usual, or wider. */
export function comparedWithUsual(
  project: Project,
  scene: OwnScene,
): "closer" | "wider" | "same" {
  const { zoom } = sceneZoom(project, scene);
  const usual = usualZoom(project, scene);
  return zoom > usual ? "closer" : zoom < usual ? "wider" : "same";
}
/** Shows the same again as without this scene. */
export const resetScene = (
  project: Project,
  scene: OwnScene,
): Partial<VisualSettings> =>
  replaceScene(project, scene, ({ time }) => ({
    time,
    // One of both views is still the only one.
    ...(project.frameMode === "split" && isLone(scene) && { only: scene.only }),
  }));
/** Looks closer at this one of both views, and at the other one as usual. */
export function lookCloserAt(
  project: Project,
  { time }: OwnScene,
  closer: 0 | 1,
): Partial<VisualSettings> {
  const scene: OwnScene = { time, closer };
  return zoomScene(
    { ...project, ...replaceScene(project, scene, () => scene) },
    scene,
    closerThan(project, scene),
  );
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
  const { item } = cutaway;
  const area = cutawayArea(project, cutaway, time, width, height);
  const { whole, crop } = cutawayCrop(cutaway, time, area);
  return {
    x: aim(item.x ?? 50, by.x, {
      travel: cutaway.width - whole.sw,
      reach: crop.sw * (width / area.width),
    }),
    y: aim(item.y ?? 50, by.y, {
      travel: cutaway.height - whole.sh,
      reach: crop.sh * (height / area.height),
    }),
  };
}
/** The direction in which a cutaway has more to show than what is in view. */
export function cutawayAxis(
  project: Project,
  cutaway: ShownCutaway,
  time = 0,
): "x" | "y" | undefined {
  if (cutaway.item.fit === "contain") return;
  const { width, height } = frameSize(project);
  const area = cutawayArea(project, cutaway, time, width, height);
  const { whole } = cutawayCrop(cutaway, 0, area);
  if (cutaway.width - whole.sw >= 1) return "x";
  return cutaway.height - whole.sh >= 1 ? "y" : undefined;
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
  time = 0,
): Partial<VisualSettings> {
  const scene = ownSceneAt(project, { time, panel });
  if (scene) {
    const { zoom } = ownZoom(project, scene, frameSize(project));
    return zoomScene(project, scene, zoom * 100 * factor);
  }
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
  const area = splitPanels(width, height, project)[panel];
  const { x, y } = keepMiddle(
    project,
    project,
    { ...area, zoom: closeness(project, view[panel]) },
    { ...area, zoom: closeness(project, part) },
  )(part);
  return panel
    ? { splitX2: x, splitY2: y, splitZoom2: part.zoom }
    : { splitX: x, splitY: y, splitZoom: part.zoom };
}

/** The picture stays where it is at this moment, to be aimed by hand. */
export function stopFollowing(
  project: Project,
  time: number,
): Partial<VisualSettings> {
  // What scenes show was following as well. They look at the same now.
  const scenes = scenesOf(project);
  const plain = scenes?.some(({ follows }) => follows)
    ? withScenes(
        project,
        scenes.map((scene) =>
          scene.follows && isOwn(scene) ? withoutAim(scene) : scene,
        ),
      )
    : {};
  if (project.frameMode !== "split") {
    const { x, y } = cropFocusAtTime(project, time);
    return { cropX: x, cropY: y, cropKeyframes: [], ...plain };
  }
  const track = project.splitKeyframes ?? [];
  const away = (point: { time: number }) => Math.abs(point.time - time);
  const shared = track
    .filter(({ parts }) => parts.length === 2)
    .sort((a, b) => away(a) - away(b));
  const now = splitViewAt(project, time);
  const [first, second] = now.length === 2 ? now : (shared[0]?.parts ?? now);
  return {
    splitKeyframes: [],
    ...(second && standing([first, second])),
    ...plain,
  };
}

/** Settings that aim the picture, instead of saying how it looks. */
const AIMS: ReadonlySet<string> = new Set<keyof VisualSettings>([
  "cropX",
  "cropY",
  "cropKeyframes",
  "cropScenes",
  ...SPLIT_KEYS,
]);
export const isAim = (changes: Partial<VisualSettings>): boolean =>
  Object.keys(changes).some((key) => AIMS.has(key));

/** How much of the frame the first view of a split screen has, in percent. */
export function roomOf(project: Project): number {
  const { width, height } = frameSize(project);
  return Math.round(firstShare(width, height, project) * 10) / 10;
}
/** Settings that give it this much, and the rest to the other one. */
export function divideAt(project: Project, percent: number) {
  const { width, height } = frameSize(project);
  return dividedAt(width, height, percent);
}
/** Which view lies on the other one in this frame, if one of them does. */
export function cornerView(project: Project): 0 | 1 | undefined {
  const { width, height } = frameSize(project);
  return smallOne(splitPanels(width, height, project));
}
/** Close enough to a good place for the line between both views, in percent. */
const DIVIDER_SNAP = 2;
/** The shape of nearly every screen, game and video. */
export const WIDE_SHAPE = 1.7778;
/** Ways to divide the frame that need no measuring. */
export const HALVES = { splitShape: 0, splitShape2: 0 } as const;
export const WIDE_FIRST = { splitShape: WIDE_SHAPE, splitShape2: 0 } as const;
export const WIDE_SECOND = { splitShape: 0, splitShape2: WIDE_SHAPE } as const;
/**
 * Where the line between both views lands: in the middle, or where one of them
 * shows a whole screen, when it is close to that.
 */
export function placeDivider(project: Project, percent: number) {
  const { width, height } = frameSize(project);
  const snapped = [HALVES, WIDE_FIRST, WIDE_SECOND].find(
    (room) =>
      Math.abs(firstShare(width, height, room) - percent) < DIVIDER_SNAP &&
      smallOne(splitPanels(width, height, room)) === undefined,
  );
  return {
    snapped: !!snapped,
    room: snapped ?? divideAt(project, percent),
  };
}
/** One view fills every frame, and the other one lies on it in a corner. */
export const cornerRoom = ({
  splitShape,
  splitShape2,
}: Pick<VisualSettings, "splitShape" | "splitShape2">) =>
  !splitShape && splitShape2
    ? ({ splitShape: 0, splitShape2: "frame" } as const)
    : ({ splitShape: "frame", splitShape2: 0 } as const);

/** Lets the views of one clip, or of all clips, change places. */
export function swapViews(project: Project, clipId?: string): Project {
  const swapped = (settings: Project): Partial<VisualSettings> => {
    const [first, second] = standingView(settings);
    const { splitKeyframes: track, splitShape = 0, splitShape2 = 0 } = settings;
    const { splitScenes: scenes } = settings;
    // Beside each other they take their room along. The one in the corner
    // changes places with what is behind it.
    const moves =
      (splitShape || splitShape2) && cornerView(settings) === undefined;
    return {
      ...standing([second, first]),
      ...(moves && { splitShape: splitShape2, splitShape2: splitShape }),
      ...(track?.length && {
        splitKeyframes: movedAlong(track, (track) =>
          mapParts(
            track,
            (_, index, parts) => parts[parts.length - 1 - index]!,
          ),
        ),
      }),
      // Whoever is seen alone or closer still is, and only has another place.
      ...(scenes?.length && {
        splitScenes: movedAlong(scenes, (scenes) =>
          scenes.map((scene) => {
            if (!isOwn(scene)) return scene;
            const view = viewIn(scene) ? (0 as const) : (1 as const);
            return {
              ...scene,
              ...(isLone(scene) ? { only: view } : { closer: view }),
            };
          }),
        ),
      }),
    };
  };
  const clips = project.clips.map((clip) => {
    const own = [...SPLIT_KEYS, ...ROOM_KEYS].filter(
      (key) => clip.appearance?.[key] !== undefined,
    );
    if (clipId ? clip.id !== clipId : !own.length) return clip;
    const changes = swapped(projectForClip(project, clip));
    // Its scenes can be all that is its own. The rest is swapped for all clips.
    const { splitScenes } = changes;
    const only = !clipId && own.every((key) => key === "splitScenes");
    return {
      ...clip,
      appearance: { ...clip.appearance, ...(only ? { splitScenes } : changes) },
    };
  });
  return { ...project, ...(!clipId && swapped(project)), clips };
}

/** Zooms one clip, or all of them, and keeps its middle where it is. */
export const zoomTo = (
  project: Project,
  cropZoom: number,
  clipId?: string,
): Project =>
  keepAims(project, applyAppearance(project, { cropZoom }, clipId), clipId);

/** Settings that change which part of a video fits into a view. */
const RESHAPES: readonly (keyof VisualSettings)[] = [
  "aspect",
  "cardShape",
  "cropZoom",
  "frameMode",
  "splitShape",
  "splitShape2",
];
export const isReshaped = (changes: Partial<VisualSettings>): boolean =>
  RESHAPES.some((key) => changes[key] !== undefined) && !isAim(changes);
/**
 * After the shape or the zoom of one clip has changed, or of all clips, this
 * keeps what was in the middle of the picture there, wherever a crop goes.
 */
export function keepAims(
  before: Project,
  after: Project,
  clipId?: string,
): Project {
  const index = before.clips.findIndex(({ id }) => id === clipId);
  if (index >= 0)
    return applyAppearance(after, aimsAgain(before, after, index), clipId);
  return {
    ...after,
    ...aimAgain(before, after),
    clips: after.clips.map((_, index) => keepOwnAims(before, after, index)),
  };
}
const aimsAgain = (before: Project, after: Project, index: number) =>
  aimAgain(
    projectForClip(before, before.clips[index]),
    projectForClip(after, after.clips[index]),
  );
/** Whatever a clip does not decide for itself comes from the project. */
function keepOwnAims(before: Project, after: Project, index: number): Clip {
  const clip = after.clips[index];
  const own: Partial<VisualSettings> = clip.appearance ?? {};
  const aims = Object.entries(aimsAgain(before, after, index)).filter(
    ([key]) => own[key as keyof VisualSettings] !== undefined,
  );
  return aims.length
    ? { ...clip, appearance: { ...own, ...Object.fromEntries(aims) } }
    : clip;
}
/** Gives one clip the look or the sound of its project again. */
export function followProject(
  project: Project,
  kind: SettingsKind,
  clipId: string,
): Project {
  const { clips } = project;
  const index = clips.findIndex(({ id }) => id === clipId);
  if (index < 0) return project;
  const appearance = withoutOwnSettings(clips[index], kind, project);
  const next = {
    ...project,
    clips: clips.with(index, { ...clips[index], appearance }),
  };
  const clip = keepOwnAims(project, next, index);
  return { ...next, clips: next.clips.with(index, clip) };
}

/** The aims that have to change, to look at the same as before. */
export function aimAgain(
  before: Project,
  after: Project,
): Partial<VisualSettings> {
  const [was, is] = [before, after].map(({ frameMode = "fill" }) => frameMode);
  // The other layouts have the same only view, with more or less around it.
  if (was !== is)
    return was === "split" || is === "split" ? {} : scenesAgain(before, after);
  if (was === "split") {
    const viewIn = (
      project: Project,
      part: SplitPart,
      index: number,
      alone: boolean,
    ): Shown => {
      const { width, height } = frameSize(project);
      const area = alone
        ? { width, height }
        : splitPanels(width, height, project)[index];
      return { ...area, zoom: closeness(project, part) };
    };
    const again = (
      part: SplitPart,
      index: number,
      { length }: readonly SplitPart[],
    ) =>
      keepMiddle(
        before,
        before,
        viewIn(before, part, index, length === 1),
        viewIn(after, part, index, length === 1),
      )(part);
    const view = standingView(before);
    const { splitKeyframes: track = [] } = before;
    const moved = movedAlong(track, (track) => mapParts(track, again));
    return {
      ...changed(
        standing(view),
        standing([again(view[0], 0, view), again(view[1], 1, view)]),
      ),
      ...(!same(track, moved) && { splitKeyframes: moved }),
      ...scenesAgain(before, after),
    };
  }
  const { cropX, cropY = 50, cropKeyframes = [] } = before;
  const viewIn = (project: Project): Shown => {
    const { width, height } = frameSize(project);
    const { cropZoom = MIN_ZOOM } = project;
    return { ...pictureArea(project, width, height), zoom: cropZoom / 100 };
  };
  // Both ways to count positions mean about the same place.
  const again = keepMiddle(
    before,
    croppedPictures(after),
    viewIn(before),
    viewIn(after),
  );
  const { x, y } = again({ x: cropX, y: cropY });
  const moved = movedAlong(cropKeyframes, (track) => track.map(again));
  return {
    ...changed({ cropX, cropY }, { cropX: x, cropY: y }),
    ...(!same(cropKeyframes, moved) && { cropKeyframes: moved }),
    ...scenesAgain(before, after),
  };
}
/** The same for what each scene is aimed at, and how close it is. */
export function scenesAgain(
  before: Project,
  after: Project,
): Partial<VisualSettings> {
  const [was, is] = [scenesOf(before), scenesOf(after) ?? []];
  const aimed = movedAlong(is, (scenes) =>
    scenes.map((scene, index) =>
      sceneAgain(before, after, was?.[index], scene),
    ),
  );
  return same(is, aimed) ? {} : withScenes(after, aimed);
}
function sceneAgain(
  before: Project,
  after: Project,
  was: Scene | undefined,
  is: Scene,
): Scene {
  if (!was || !isOwn(was) || !isOwn(is)) return is;
  const next: OwnScene = { ...is, ...asClose(before, after, is) };
  if (!was.points?.length || !is.points) return next;
  const shownIn = (project: Project, scene: OwnScene): Shown | undefined => {
    const views = viewsAt(project, scene.time, frameSize(project), { scene });
    const view = isLone(scene) ? views[0] : views[scene.closer];
    return view && { ...view.place, zoom: view.zoom };
  };
  const [from, to] = [shownIn(before, was), shownIn(after, next)];
  if (!from || !to) return next;
  const [{ pictures }] = viewsAt(before, was.time, frameSize(before));
  return {
    ...next,
    points: is.points.map(keepMiddle(before, pictures, from, to)),
  };
}
/** The zoom of a scene that is as much closer than usual as it was before. */
function asClose(
  before: Project,
  after: Project,
  scene: OwnScene,
): Pick<Scene, "zoom"> {
  const { min, max } = SCENE_ZOOM;
  // All of it is all of it, wherever that is.
  if (scene.zoom === undefined || scene.zoom <= min) return {};
  const [was, is] = [before, after].map((project) => {
    const plain = { time: scene.time, ...plainly(scene) } as OwnScene;
    return ownZoom(project, plain, frameSize(project));
  });
  const split = before.frameMode === "split";
  // An only view has all of the frame, whatever it has beside the other one.
  const times = !split
    ? is.zoom / was.zoom
    : isLone(scene) && was.whole && is.whole
      ? is.least / was.least
      : 1;
  const zoom = Math.round(scene.zoom * times * 100) / 100;
  return { zoom: Math.max(min, Math.min(max, zoom)) };
}
const same = (a: readonly object[], b: readonly object[]) =>
  JSON.stringify(a) === JSON.stringify(b);
/** What is different in the second one. */
const changed = <T extends object>(before: T, after: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(after).filter(
      ([key, value]) => value !== before[key as keyof T],
    ),
  ) as Partial<T>;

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
