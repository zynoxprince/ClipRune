import { pointBefore } from "./crop-motion";
import { speedOf, type ClipRange } from "./cuts";
import { zoomFrameRect, type FrameRect } from "./framing";
import type { Size } from "./own-view";
import { cropRect, moveWithin, pictureSpan } from "./pictures";
import { BOTH_VIEWS, sceneAt, scenesOf, type View } from "./scenes";
import type { Panel } from "./split-panels";
import { isLone } from "./split-view";
import type { Project, Scene } from "./types";
import { viewsAt, type Room, type SeenView } from "./views";

/** Seconds of the finished clip in which views get to their new places. */
export const GLIDE_SECONDS = 0.5;
/** What changes this soon after a jump, in seconds, changes with it. */
const AT_A_JUMP = 0.05;

type Crop = Pick<FrameRect, "sx" | "sy" | "sw" | "sh">;
/** A view with the part of the video that it shows. */
export type DrawnView = {
  place: Panel;
  crop: Crop;
  /** Less than 1 while it comes or goes. */
  opacity: number;
};
/** What is blurred of the video for whatever its views leave empty. */
export type Behind = { crop: FrameRect; opacity: number };
export type Drawing = {
  /** The first one is behind all others. */
  views: DrawnView[];
  /** Nothing if they fill the frame. */
  behind: Behind[];
  /** Views are on their way right now. */
  moving: boolean;
};

/**
 * The scene that is just ending, as long as views are still on their way to the
 * next one, and how much of that way is behind them.
 */
export function glideAt(
  project: Pick<
    Project,
    "frameMode" | "splitScenes" | "cropScenes" | "splitChange" | "parts"
  >,
  time: number,
  range: ClipRange,
): { before: Scene; share: number } | undefined {
  const { splitChange = "glide", parts = [] } = project;
  const scenes = scenesOf(project) ?? [];
  const index = pointBefore(scenes, time);
  if (index < 0 || splitChange === "cut") return;
  const since = scenes[index].time;
  const share = (time - since) / (GLIDE_SECONDS * speedOf(range));
  // Nobody sees where views come from at the start of a clip or after a jump,
  const jumped = range.cuts?.some(
    ({ start, end }) => end > since - AT_A_JUMP && start < time,
  );
  // nor where another video begins.
  const isOther = parts.some(
    ({ start }) => start > since - AT_A_JUMP && start <= time,
  );
  if (share >= 1 || since <= range.start || jumped || isOther) return;
  return { before: scenes[index - 1] ?? BOTH_VIEWS, share: eased(share) };
}
const eased = (share: number) =>
  share < 0.5 ? 4 * share ** 3 : 1 - (2 - 2 * share) ** 3 / 2;
export const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

type Shown = SeenView & {
  crop: Crop;
  /** Where the video is blurred, if this view leaves some of the frame empty. */
  behind?: { x: number; y: number };
};
/** What is seen in a scene, by which view it is. */
type State = Partial<Record<View, Shown>>;

/** Everything that is drawn of a video at some moment, in any layout. */
export function drawingAt(
  project: Project,
  video: Size,
  time: number,
  room: Room,
  range: ClipRange,
  /** How much closer all of it is, and what of that is also for a whole picture. */
  { motion = 1, whole = 1 }: { motion?: number; whole?: number } = {},
): Drawing {
  const split = project.frameMode === "split";
  /**
   * Whether something behind a view can be seen. That is always there behind a
   * video that is seen as a whole, because transitions can uncover it.
   */
  const isBare = ({ place }: SeenView, scene: Scene) =>
    split
      ? isLone(scene) && !fills(place, room)
      : project.frameMode === "fit" || !fills(place, room);
  const stateIn = (scene: Scene = BOTH_VIEWS, other?: Scene) => {
    const views = viewsAt(project, time, room, { scene, video });
    const places = views.map((view): Shown => {
      const { place, focus, zoom, pictures } = view;
      const bare = isBare(view, scene);
      const crop = cropRect(pictures, video, place, focus, zoom);
      return {
        ...view,
        // A card is cut off by its edges, like the frame does it elsewhere.
        crop: zoomFrameRect(crop, bare && !place.radius ? whole : motion),
        ...(bare && {
          // Nothing moves behind the only view that a layout has.
          behind: split
            ? focus
            : { x: moveWithin(pictures, focus.x, () => 50), y: 50 },
        }),
      };
    });
    // Somebody who is there alone can be seen in either view.
    const only = scene?.only ?? (places.length === 1 ? (other?.only ?? 0) : 0);
    return (
      places.length === 1 ? { [only]: places[0] } : { ...places }
    ) as State;
  };
  const scene = sceneAt(scenesOf(project), time);
  const glide = glideAt(project, time, range);
  const to = stateIn(scene, glide?.before);
  if (!glide) {
    const views = all(to);
    return {
      // Whatever lies on top of the other one comes last.
      views: views
        .map(({ place, crop }) => ({ place, crop, opacity: 1 }))
        .sort((a, b) => Number(!!a.place.radius) - Number(!!b.place.radius)),
      behind: behindThem(video, room, to),
      moving: false,
    };
  }
  const from = stateIn(glide.before, scene);
  return {
    views: between(video, from, to, glide.share),
    behind: behindThem(video, room, to, from, glide.share),
    moving: true,
  };
}
const all = (state: State) => [state[0], state[1]].filter((view) => !!view);
/** One background turns into the other while views are on their way. */
function behindThem(
  video: Size,
  frame: Size,
  to: State,
  from: State = {},
  share = 1,
): Behind[] {
  const [was, is] = [from, to].map((state) =>
    all(state).flatMap(({ behind, pictures }) =>
      behind ? [cropRect(pictures, video, frame, behind)] : [],
    ),
  );
  const same = was[0]?.sx === is[0]?.sx && was[0]?.sy === is[0]?.sy;
  return [...(same ? [] : was), ...is].map((crop, index) => ({
    crop,
    opacity: index ? share : 1,
  }));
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
      const view = moved(video, was, is, share);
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
function moved(video: Size, from: Shown, to: Shown, share: number): DrawnView {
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
  const span = pictureSpan(to.pictures, video.width, to.focus.x);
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
