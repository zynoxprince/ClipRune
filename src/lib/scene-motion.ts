import { pointBefore } from "./crop-motion";
import { speedOf, type ClipRange } from "./cuts";
import { zoomFrameRect } from "./framing";
import { cropRect, pictureSpan, type Pictures } from "./pictures";
import { BOTH_VIEWS, sceneAt, type View } from "./scenes";
import type { Panel } from "./split-panels";
import { isLone, splitPlaces, type PlacedView } from "./split-view";
import type { SplitScene, VisualSettings } from "./types";

/** Seconds of the finished clip in which views get to their new places. */
export const GLIDE_SECONDS = 0.5;
/** What changes this soon after a jump, in seconds, changes with it. */
const AT_A_JUMP = 0.05;

type Size = { width: number; height: number };
type Crop = { sx: number; sy: number; sw: number; sh: number };
/** A view with the part of the video that it shows. */
export type DrawnView = {
  place: Panel;
  crop: Crop;
  /** Less than 1 while it comes or goes. */
  opacity: number;
};
/** Where the video is blurred for whatever its views leave empty. */
export type Behind = { x: number; y: number; opacity: number };
export type Drawing = {
  /** The first one is behind all others. */
  views: DrawnView[];
  /** Nothing if they fill the frame. */
  behind: Behind[];
  /** Views are on their way right now. */
  moving: boolean;
};
type Settings = Parameters<typeof splitPlaces>[0] &
  Pick<VisualSettings, "splitChange">;

/**
 * The scene that is just ending, as long as views are still on their way to the
 * next one, and how much of that way is behind them.
 */
export function glideAt(
  { splitScenes: scenes = [], splitChange = "glide" }: Settings,
  time: number,
  range: ClipRange,
): { before: SplitScene; share: number } | undefined {
  const index = pointBefore(scenes, time);
  if (index < 0 || splitChange === "cut") return;
  const since = scenes[index].time;
  const share = (time - since) / (GLIDE_SECONDS * speedOf(range));
  // Nobody sees where views come from at the start of a clip or after a jump.
  const jumped = range.cuts?.some(
    ({ start, end }) => end > since - AT_A_JUMP && start < time,
  );
  if (share >= 1 || since <= range.start || jumped) return;
  return { before: scenes[index - 1] ?? BOTH_VIEWS, share: eased(share) };
}
const eased = (share: number) =>
  share < 0.5 ? 4 * share ** 3 : 1 - (2 - 2 * share) ** 3 / 2;
export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

type Shown = PlacedView & { crop: Crop; bare: boolean };
/** What is seen in a scene, by which view it is. */
type State = Partial<Record<View, Shown>>;

/** Everything that is drawn of a split screen at some moment. */
export function drawingAt(
  settings: Settings,
  video: Size,
  time: number,
  frame: Size,
  range: ClipRange,
  /** How much closer all of it is, and what of that is also for a whole picture. */
  { motion = 1, whole = 1 }: { motion?: number; whole?: number } = {},
): Drawing {
  const stateIn = (scene: SplitScene | undefined, other?: SplitScene) => {
    const places = splitPlaces(
      settings,
      time,
      frame.width,
      frame.height,
      scene ?? BOTH_VIEWS,
    ).map((view): Shown => {
      const { place, focus, zoom } = view;
      const bare = !place.radius && !fills(place, frame) && isLone(scene);
      const crop = cropRect(settings, video, place, focus, zoom);
      return {
        ...view,
        bare,
        crop: zoomFrameRect(crop, bare ? whole : motion),
      };
    });
    // Somebody who is there alone can be seen in either view.
    const only = scene?.only ?? (places.length === 1 ? (other?.only ?? 0) : 0);
    return (
      places.length === 1 ? { [only]: places[0] } : { ...places }
    ) as State;
  };
  const scene = sceneAt(settings.splitScenes, time);
  const glide = glideAt(settings, time, range);
  const to = stateIn(scene, glide?.before);
  if (!glide) {
    const views = all(to);
    return {
      // Whatever lies on top of the other one comes last.
      views: views
        .map(({ place, crop }) => ({ place, crop, opacity: 1 }))
        .sort((a, b) => Number(!!a.place.radius) - Number(!!b.place.radius)),
      behind: behindThem(to),
      moving: false,
    };
  }
  const from = stateIn(glide.before, scene);
  return {
    views: between(settings, video, from, to, glide.share),
    behind: behindThem(to, from, glide.share),
    moving: true,
  };
}
const all = (state: State) => [state[0], state[1]].filter((view) => !!view);
/** One background turns into the other while views are on their way. */
function behindThem(to: State, from: State = {}, share = 1): Behind[] {
  const [was, is] = [from, to].map(
    (state) => all(state).find(({ bare }) => bare)?.focus,
  );
  const same = was && is && was.x === is.x && was.y === is.y;
  const [first, second] = was && !same ? [was, is] : [is];
  return [
    ...(first ? [{ x: first.x, y: first.y, opacity: 1 }] : []),
    ...(second ? [{ x: second.x, y: second.y, opacity: share }] : []),
  ];
}
const fills = (place: Panel, { width, height }: Size) =>
  covers(place, { x: 0, y: 0, width, height });
const covers = (a: Panel, b: Panel) =>
  a.x <= b.x &&
  a.y <= b.y &&
  a.x + a.width >= b.x + b.width &&
  a.y + a.height >= b.y + b.height;

/** The way from one scene to another, from 0 to 1. */
function between(
  pictures: Pictures,
  video: Size,
  from: State,
  to: State,
  share: number,
): DrawnView[] {
  const behind: DrawnView[] = [];
  const front: DrawnView[] = [];
  const onTop: DrawnView[] = [];
  const stays = ([0, 1] as const).some((view) => from[view] && to[view]);
  const hidden = (view: Shown, state: State) =>
    all(state).length === 1 && covers(all(state)[0].place, view.place);
  for (const view of [0, 1] as const) {
    const [was, is] = [from[view], to[view]];
    if (was && is) {
      const view = moved(pictures, video, was, is, share);
      // A view in a corner stays on top of the one that moves behind it.
      (was.place.radius && is.place.radius ? onTop : front).push(view);
    } else if (was?.place.radius) onTop.push(shrunk(was, 1 - share));
    else if (is?.place.radius) onTop.push(shrunk(is, share));
    // What gets covered or uncovered by the other one needs no more than that.
    else if (was)
      behind.push({ ...was, opacity: hidden(was, to) ? 1 : 1 - share });
    else if (is && stays)
      behind.push({ ...is, opacity: hidden(is, from) ? 1 : share });
    else if (is) front.push({ ...is, opacity: share });
  }
  return [...behind, ...front, ...onTop].map(({ place, crop, opacity }) => ({
    place,
    crop,
    opacity,
  }));
}

/** A small view comes out of its own middle, and goes back into it. */
function shrunk({ place, crop }: Shown, share: number): DrawnView {
  const { x, y, width, height, radius = 0 } = place;
  return {
    place: {
      x: x + (width * (1 - share)) / 2,
      y: y + (height * (1 - share)) / 2,
      width: width * share,
      height: height * share,
      radius: radius * share,
    },
    crop,
    opacity: 1,
  };
}

/** A view on its way to another place, which it always fills. */
function moved(
  pictures: Pictures,
  video: Size,
  from: Shown,
  to: Shown,
  share: number,
): DrawnView {
  const [a, b] = [from.place, to.place];
  const place = {
    x: mix(a.x, b.x, share),
    y: mix(a.y, b.y, share),
    width: mix(a.width, b.width, share),
    height: mix(a.height, b.height, share),
    radius: mix(a.radius ?? 0, b.radius ?? 0, share),
  };
  // Pixels of the video for one of the frame. Getting closer looks even if
  // each step is by the same factor.
  const [near, far] = [from.crop.sw / a.width, to.crop.sw / b.width];
  const usual = near ** (1 - share) * far ** share;
  const span = pictureSpan(pictures, video.width, to.focus.x);
  const pixels = Math.min(
    usual,
    span.width / place.width,
    video.height / place.height,
  );
  // One point of the picture stays where it is while everything grows.
  const along =
    Math.abs(far / near - 1) < 1e-3 ? share : (usual - near) / (far - near);
  const middle = (at: "sx" | "sy", size: "sw" | "sh") =>
    mix(
      from.crop[at] + from.crop[size] / 2,
      to.crop[at] + to.crop[size] / 2,
      along,
    );
  const sw = place.width * pixels;
  const sh = place.height * pixels;
  const inside = (at: number, start: number, room: number) =>
    start + Math.max(0, Math.min(room, at - start));
  return {
    place,
    crop: {
      sx: inside(middle("sx", "sw") - sw / 2, span.left, span.width - sw),
      sy: inside(middle("sy", "sh") - sh / 2, 0, video.height - sh),
      sw,
      sh,
    },
    opacity: 1,
  };
}
