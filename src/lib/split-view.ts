import {
  cropKeyframesError,
  MAX_CROP_KEYFRAMES,
  pointBefore,
  positionAt,
} from "./crop-motion";
import { SPLIT_FOCUS } from "./framing";
import {
  areApart,
  keepMiddle,
  pictureAt,
  pictureSpan,
  type Pictures,
  type Shown,
} from "./pictures";
import { sceneAt, type View } from "./scenes";
import {
  shapedOne,
  splitPanels,
  type Panel,
  type SplitRoom,
} from "./split-panels";
import type {
  Project,
  SplitKeyframe,
  SplitPart,
  SplitScene,
  VisualSettings,
} from "./types";

type Parts = SplitKeyframe["parts"];
/** Every setting that says what the views of a split screen show. */
export const SPLIT_KEYS = [
  "splitX",
  "splitY",
  "splitZoom",
  "splitX2",
  "splitY2",
  "splitZoom2",
  "splitKeyframes",
  "splitScenes",
] as const satisfies readonly (keyof VisualSettings)[];
type Split = Pick<VisualSettings, (typeof SPLIT_KEYS)[number]>;
/** Every setting that says how much of the frame each of them has. */
export const ROOM_KEYS = [
  "splitShape",
  "splitShape2",
  "splitCorner",
  "splitCornerSize",
  "splitCornerShape",
] as const satisfies readonly (keyof SplitRoom)[];

/** A panel can also show more than the zoom of the whole clip would. */
export const PART_ZOOM = { min: 30, max: 400 } as const;
/** The least of these is less than any view needs to be seen as a whole. */
export const SCENE_ZOOM = { min: 10, max: 400 } as const;

/**
 * What the panels of a split screen show, or the only one there is. What
 * somebody wants to see instead of that is in its scenes.
 */
export function splitViewAt(settings: Split & Pictures, time: number): Parts {
  const { splitKeyframes: track } = settings;
  if (!track?.length) return standingView(settings);
  const at = Math.max(0, pointBefore(track, time));
  const { time: since, parts } = track[at];
  // There is nothing in between two panels and one.
  const alike = (index: number) => track[index]?.parts.length === parts.length;
  if (time <= since || !alike(at + 1) || sameParts(parts, track[at + 1].parts))
    return parts;
  // How fast it moves here depends on where it comes from and goes next.
  const near = track.slice(at - Number(alike(at - 1)), at + 2);
  if (alike(at + 2)) near.push(track[at + 2]);
  return parts.map((part, index) => ({
    ...part,
    ...positionAt(
      near.map(({ time, parts }) => ({ ...parts[index]!, time })),
      time,
      settings,
    ),
  })) as Parts;
}

/** Where both panels are aimed as long as they follow nobody. */
export const standingView = ({
  splitX: x = SPLIT_FOCUS.x,
  splitY: y = SPLIT_FOCUS.y,
  splitX2: x2 = SPLIT_FOCUS.x2,
  splitY2: y2 = SPLIT_FOCUS.y2,
  splitZoom: zoom = 100,
  splitZoom2: zoom2 = 100,
}: Split): [SplitPart, SplitPart] => [
  { x, y, zoom },
  { x: x2, y: y2, zoom: zoom2 },
];
/** The settings for that. */
export const standing = ([a, b]: readonly [SplitPart, SplitPart]) => ({
  splitX: a.x,
  splitY: a.y,
  splitZoom: a.zoom ?? 100,
  splitX2: b.x,
  splitY2: b.y,
  splitZoom2: b.zoom ?? 100,
});

/** Whether two views share the frame at this moment. */
export const isShared = (
  settings: Split & Pick<VisualSettings, "frameMode">,
  time: number,
): boolean =>
  settings.frameMode === "split" &&
  sceneAt(settings.splitScenes, time)?.only === undefined &&
  splitViewAt(settings, time).length === 2;

type Shared = Split & Pictures & SplitRoom & Pick<VisualSettings, "frameMode">;
/**
 * The two panels at this moment. A picture that shares the frame with a single
 * view of the video has half of it.
 */
export const panelsAt = (
  settings: Shared,
  time: number,
  width: number,
  height: number,
): [Panel, Panel] =>
  splitPanels(width, height, isShared(settings, time) ? settings : undefined);
/** Which of them stays with the video when a picture takes the other one. */
export const videoPanel = (settings: Shared, time: number): 0 | 1 =>
  shapedOne(settings) === 1 && isShared(settings, time) ? 0 : 1;

type Placed = Split &
  Pictures &
  SplitRoom &
  Pick<VisualSettings, "cropZoom"> &
  Pick<Project, "width" | "height">;
/** A view with its place in the frame, and how closely it looks at what. */
export type PlacedView = { place: Panel; focus: SplitPart; zoom: number };
/** Every view of a split screen that is seen. */
export function splitPlaces(
  settings: Placed,
  time: number,
  width: number,
  height: number,
  scene = sceneAt(settings.splitScenes, time),
): PlacedView[] {
  if (isLone(scene))
    return [loneView(settings, scene, time, { width, height })];
  const parts = splitViewAt(settings, time);
  const shared = parts.length === 2;
  const places = shared
    ? splitPanels(width, height, settings)
    : [{ x: 0, y: 0, width, height }];
  return places.map((place: Panel, index) => {
    const focus = parts[index]!;
    const usual = { place, focus, zoom: closeness(settings, focus) };
    if (!looksCloser(scene) || (shared && scene.closer !== index)) return usual;
    const own = shared
      ? scene
      : forSomebodyAlone(settings, scene, usual.zoom, { width, height });
    return closerView(settings, own, usual, time);
  });
}
/** A scene in which only one view is seen. */
export type LoneScene = SplitScene & { only: View };
export const isLone = (scene: SplitScene | undefined): scene is LoneScene =>
  scene?.only !== undefined;
/** A scene with both views, of which one looks closer than usual. */
type CloserScene = SplitScene & { only?: undefined; closer: View };
/** A scene that decides how one of the views looks. */
export type OwnScene = LoneScene | CloserScene;
export const isOwn = (scene: SplitScene | undefined): scene is OwnScene =>
  isLone(scene) || looksCloser(scene);
const looksCloser = (scene: SplitScene | undefined): scene is CloserScene =>
  scene?.only === undefined && scene?.closer !== undefined;
/** The view that it decides about. */
export const viewIn = (scene: OwnScene): View =>
  isLone(scene) ? scene.only : scene.closer;
/** The view that is worth a closer look, if nobody says which one. */
export function mainView(settings: Placed): View {
  const [first, second] = standingView(settings);
  return isScreen(settings, 1, second) && !isScreen(settings, 0, first) ? 1 : 0;
}
/** The same scene, aimed at what its view shows as usual. */
export const withoutAim = (scene: OwnScene): OwnScene => ({
  time: scene.time,
  ...(isLone(scene) ? { only: scene.only } : { closer: scene.closer }),
  ...(scene.zoom !== undefined && { zoom: scene.zoom }),
});
type Size = { width: number; height: number };

/** What a view shows as usual: beside the other one, or because it is alone. */
function usualView(settings: Placed, view: View, time: number, frame: Size) {
  const parts = splitViewAt(settings, time);
  const shared = parts.length === 2;
  const part = shared ? parts[view] : parts[0];
  const area = shared
    ? splitPanels(frame.width, frame.height, settings)[view]
    : frame;
  return { part, area, zoom: closeness(settings, part) };
}
/** All that a view aimed there could show. */
const pictureOf = (settings: Placed, { x }: SplitPart): Size => ({
  width: pictureSpan(settings, settings.width, x).width,
  height: settings.height,
});
/** How much bigger than itself a picture is that fits into a frame or fills it. */
function scalesOf(picture: Size, { width, height }: Size) {
  const [across, down] = [width / picture.width, height / picture.height];
  return { fits: Math.min(across, down), fills: Math.max(across, down) };
}

/** Whether a view is rather seen as a whole than cut off to fill the frame. */
const isScreen = (settings: Placed, view: View, { x }: SplitPart) =>
  settings.cameraAt === undefined
    ? !!(view ? settings.splitShape2 : settings.splitShape)
    : pictureAt(x) === "screen";

/**
 * How close the view of a scene is, in shares of what fills its part of the
 * frame. An only view looks from as near as it does beside the other one, all
 * the time. Only around a screen, or something else with a shape of its own,
 * the frame can be empty.
 */
export function ownZoom(
  settings: Placed,
  scene: OwnScene,
  frame: Size,
): { zoom: number; least: number; whole: boolean } {
  const view = viewIn(scene);
  const { part, area, zoom } = usualView(settings, view, scene.time, frame);
  const picture = pictureOf(settings, part);
  const { fits, fills } = scalesOf(picture, frame);
  // Beside the other one, it always fills the room that it has.
  const least = isLone(scene) ? fits / fills : 1;
  const whole = isScreen(settings, view, part);
  if (scene.zoom !== undefined)
    return { zoom: Math.max(least, scene.zoom / 100), least, whole };
  if (!isLone(scene)) return { zoom, least, whole };
  const usual = (scalesOf(picture, area).fills * zoom) / fills;
  return { zoom: Math.max(whole ? least : 1, usual), least, whole };
}

/** The only view of a scene, in the middle of the frame. */
function loneView(
  settings: Placed,
  scene: LoneScene,
  time: number,
  frame: Size,
): PlacedView {
  const { part, area, zoom } = usualView(settings, scene.only, time, frame);
  const picture = pictureOf(settings, part);
  const scale =
    scalesOf(picture, frame).fills * ownZoom(settings, scene, frame).zoom;
  const width = Math.min(frame.width, Math.round(picture.width * scale));
  const height = Math.min(frame.height, Math.round(picture.height * scale));
  const place = {
    x: Math.round((frame.width - width) / 2),
    y: Math.round((frame.height - height) / 2),
    width,
    height,
  };
  const closer = Math.max(1, scale / scalesOf(picture, place).fills);
  return {
    place,
    focus: aimOfScene(settings, scene, time, part, [
      { ...area, zoom },
      { ...place, zoom: closer },
    ]),
    zoom: closer,
  };
}
/** One of both views, in the same place but closer, or aimed elsewhere. */
function closerView(
  settings: Placed,
  scene: CloserScene,
  usual: PlacedView,
  time: number,
): PlacedView {
  const { place, focus } = usual;
  const zoom =
    scene.zoom === undefined ? usual.zoom : Math.max(1, scene.zoom / 100);
  return {
    place,
    focus: aimOfScene(settings, scene, time, focus, [
      { ...place, zoom: usual.zoom },
      { ...place, zoom },
    ]),
    zoom,
  };
}
/** The same step closer to somebody who has all of the frame for a while. */
function forSomebodyAlone(
  settings: Placed,
  scene: CloserScene,
  usual: number,
  frame: Size,
): CloserScene {
  const { time, closer } = scene;
  const zoomIn = (scene: CloserScene) => ownZoom(settings, scene, frame).zoom;
  const zoom = (100 * usual * zoomIn(scene)) / zoomIn({ time, closer });
  return { time, closer, zoom };
}
/** Where a scene looks: where somebody aimed it, or at the same as usual. */
function aimOfScene(
  settings: Placed,
  { points }: SplitScene,
  time: number,
  usual: SplitPart,
  [before, after]: [Shown, Shown],
): SplitPart {
  const own = points?.length && positionAt(points, time, settings);
  // What was aimed at the other picture says nothing about this one.
  return own && !areApart(settings, own.x, usual.x)
    ? own
    : keepMiddle(settings, settings, before, after)(usual);
}

/** What the picture follows at some moment, if it follows anything. */
export function followedAt(
  settings: Pick<
    VisualSettings,
    "cropKeyframes" | "frameMode" | "splitKeyframes" | "splitScenes"
  >,
  time: number,
): readonly { time: number }[] | undefined {
  if (settings.frameMode !== "split") return settings.cropKeyframes;
  const scene = sceneAt(settings.splitScenes, time);
  return isLone(scene) && scene.points?.length
    ? scene.points
    : settings.splitKeyframes;
}

/** The moments at which the picture moves by itself, as far as they are seen. */
export function movingPoints(
  settings: Parameters<typeof followedAt>[0],
): readonly { time: number }[] {
  const { frameMode, cropKeyframes, splitKeyframes, splitScenes } = settings;
  if (frameMode !== "split") return cropKeyframes ?? [];
  if (!splitScenes?.length) return splitKeyframes ?? [];
  return [splitKeyframes, ...splitScenes.map(({ points }) => points)].flatMap(
    (track = [], index) =>
      // One point in a scene is where it is aimed, all the time.
      index && track.length === 1
        ? []
        : track.filter(({ time }) => followedAt(settings, time) === track),
  );
}

/** How many times bigger a view is than it has to be. */
export const closeness = (
  { cropZoom = 100 }: Pick<VisualSettings, "cropZoom">,
  { zoom = 100 }: Pick<SplitPart, "zoom">,
): number => Math.max(1, (cropZoom / 100) * (zoom / 100));

const samePart = (a: SplitPart, b: SplitPart) =>
  a.x === b.x && a.y === b.y && (a.zoom ?? 100) === (b.zoom ?? 100);
const sameParts = (a: Parts, b: Parts) =>
  a.length === b.length && a.every((part, index) => samePart(part, b[index]!));

type Movement = Pick<
  VisualSettings,
  "cropKeyframes" | "splitKeyframes" | "splitScenes"
>;
/** Why movements of the picture cannot be used, if they cannot. */
export const movementError = (
  movement: Movement | undefined,
  duration: number,
): string | undefined =>
  cropKeyframesError(movement?.cropKeyframes, duration) ??
  splitKeyframesError(movement?.splitKeyframes, duration) ??
  splitScenesError(movement?.splitScenes, duration);

const within = (value: number, least: number, most: number) =>
  value >= least && value <= most;

export function splitKeyframesError(
  track: readonly SplitKeyframe[] | undefined,
  duration: number,
): string | undefined {
  if (!track?.length) return;
  if (track.length > MAX_CROP_KEYFRAMES)
    return `A split screen can change up to ${MAX_CROP_KEYFRAMES.toLocaleString("en-US")} times.`;
  for (const [index, { time, parts }] of track.entries()) {
    if (!within(time, 0, duration))
      return "A split screen can only change within the source video.";
    if (index && time <= track[index - 1].time)
      return "The changes of a split screen must be in their order.";
    for (const { x, y, zoom = 100 } of parts)
      if (
        !within(x, 0, 100) ||
        !within(y, 0, 100) ||
        !within(zoom, PART_ZOOM.min, PART_ZOOM.max)
      )
        return "A split screen can only show what is in the source video.";
  }
}

/** Nobody switches views more often than this in one clip. */
export const MAX_SCENES = 500;
export function splitScenesError(
  scenes: readonly SplitScene[] | undefined,
  duration: number,
): string | undefined {
  if (!scenes?.length) return;
  if (scenes.length > MAX_SCENES)
    return `A clip can switch between its views up to ${MAX_SCENES} times.`;
  const { min, max } = SCENE_ZOOM;
  for (const [index, { time, zoom = 100, points }] of scenes.entries()) {
    if (!within(time, 0, duration))
      return "Views can only be switched within the source video.";
    if (index && time <= scenes[index - 1].time)
      return "The moments that switch views must be in their order.";
    if (!within(zoom, min, max))
      return `A view of a split screen can be zoomed from ${min}% to ${max}%.`;
    const error = cropKeyframesError(points, duration);
    if (error) return error;
  }
}

/** Changes every view of a track. */
export const mapParts = (
  track: readonly SplitKeyframe[],
  change: (part: SplitPart, index: number, parts: Parts) => SplitPart,
): SplitKeyframe[] =>
  track.map(({ time, parts }) => ({
    time,
    parts: parts.map((part, index) => change(part, index, parts)) as Parts,
  }));

/**
 * Aims one view somewhere else. Where it stands still, it does so for as long
 * as it would have; on its way, it gets there at this moment.
 */
export function aimPart(
  track: readonly SplitKeyframe[],
  time: number,
  part: number,
  focus: Pick<SplitPart, "x" | "y">,
): SplitKeyframe[] {
  const aim = (point: SplitKeyframe) =>
    mapParts([point], (old, index) =>
      index === part ? { ...old, ...focus } : old,
    )[0];
  /** Whether this view is the same at one point and the next. */
  const holds = (index: number) => {
    const [from, to] = [track[index]?.parts, track[index + 1]?.parts];
    return (
      !!from?.[part] &&
      !!to?.[part] &&
      from.length === to.length &&
      samePart(from[part], to[part])
    );
  };
  const at = Math.max(0, pointBefore(track, time));
  const onItsWay =
    time > track[at].time &&
    track[at + 1]?.parts.length === track[at].parts.length &&
    !holds(at);
  if (onItsWay) {
    if (track.length >= MAX_CROP_KEYFRAMES)
      throw new Error(
        "This split screen changes too often to add another movement. Aim it where it stands still.",
      );
    const parts = splitViewAt({ splitKeyframes: [...track] }, time);
    return [
      ...track.slice(0, at + 1),
      aim({ time, parts }),
      ...track.slice(at + 1),
    ];
  }
  let [first, last] = [at, at];
  while (holds(first - 1)) first--;
  while (holds(last)) last++;
  return track.map((point, index) =>
    index >= first && index <= last ? aim(point) : point,
  );
}
