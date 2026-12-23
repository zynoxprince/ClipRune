import { HEAD_HEIGHT, positionAt } from "./crop-motion";
import {
  areApart,
  cropRect,
  keepMiddle,
  pictureSpan,
  type Pictures,
  type Shown,
} from "./pictures";
import type { Panel } from "./split-panels";
import type { Scene, SplitPart } from "./types";

export type Size = { width: number; height: number };
/** A view with its place in the frame, and how closely it looks at what. */
export type PlacedView = { place: Panel; focus: SplitPart; zoom: number };
/** The way a view looks as long as no scene wants it to look different. */
export type UsualView = PlacedView & {
  /** What says which picture it shows, in a video with two of them. */
  pictures: Pictures;
  /** It is rather seen as a whole than cut off to fill the frame. */
  whole: boolean;
  /** It always fills the place that it has, like a card does. */
  stays: boolean;
  /** It rather shows somebody than a screen or a picture. */
  person: boolean;
};

/** All that a view aimed there could show. */
const pictureOf = (video: Size, { pictures, focus }: UsualView): Size => ({
  width: pictureSpan(pictures, video.width, focus.x).width,
  height: video.height,
});
/** How much bigger than itself a picture is that fits into a frame or fills it. */
function scalesOf(picture: Size, { width, height }: Size) {
  const [across, down] = [width / picture.width, height / picture.height];
  return { fits: Math.min(across, down), fills: Math.max(across, down) };
}

/**
 * How close a view is, in shares of what fills the frame, or the place where it
 * stays. Without a wish it is as close as usual, but leaves nothing empty.
 * Only a view that is rather seen as a whole can do that.
 */
export function zoomOf(
  video: Size,
  usual: UsualView,
  frame: Size,
  /** In percent. */
  wish?: number,
): {
  zoom: number;
  /** All of the picture is seen up to here. */
  least: number;
  whole: boolean;
} {
  const { place, zoom, whole, stays } = usual;
  const picture = pictureOf(video, usual);
  const { fits, fills } = scalesOf(picture, frame);
  const least = stays ? 1 : fits / fills;
  if (wish !== undefined)
    return { zoom: Math.max(least, wish / 100), least, whole };
  if (stays) return { zoom, least, whole };
  const same = (scalesOf(picture, place).fills * zoom) / fills;
  return { zoom: Math.max(whole ? least : 1, same), least, whole };
}

/** The same view, as close as a scene wants it and aimed at what that says. */
export function ownView(
  video: Size,
  usual: UsualView,
  frame: Size,
  { zoom: wish, points }: Pick<Scene, "zoom" | "points">,
  time: number,
): PlacedView {
  const { place: room, focus, pictures, stays } = usual;
  const { zoom } = zoomOf(video, usual, frame, wish);
  const own = stays
    ? { place: room, zoom }
    : inTheMiddle(pictureOf(video, usual), frame, zoom);
  const aimed = points?.length && positionAt(points, time, pictures);
  return {
    ...own,
    focus:
      // What was aimed at the other picture says nothing about this one.
      aimed && !areApart(pictures, aimed.x, focus.x)
        ? aimed
        : sameMiddle(video, usual, { ...own.place, zoom: own.zoom }),
  };
}
/** Places are in whole pixels, so that much of a view can be missing. */
const ROUNDING = 2;
/** Where to aim a view so that it has the same in its middle as usual. */
function sameMiddle(
  video: Size,
  { place, focus, zoom, pictures, person }: UsualView,
  after: Shown,
): SplitPart {
  const before = { ...place, zoom };
  const isCut = (view: Shown) => {
    const { sh } = cropRect(pictures, video, view, focus, view.zoom);
    return (video.height / sh - 1) * view.height >= ROUNDING;
  };
  // Nobody had a reason to aim a view higher that shows all of the height.
  // Heads are above its middle, and should not be cut off.
  const heads = person && focus.y === 50 && !isCut(before) && isCut(after);
  const same = keepMiddle(video, pictures, before, after)(focus);
  return heads ? { ...same, y: HEAD_HEIGHT } : same;
}
/** As much of the frame as a picture fills when it is this close. */
function inTheMiddle(picture: Size, frame: Size, zoom: number) {
  const scale = scalesOf(picture, frame).fills * zoom;
  const width = Math.min(frame.width, Math.round(picture.width * scale));
  const height = Math.min(frame.height, Math.round(picture.height * scale));
  const place = {
    x: Math.round((frame.width - width) / 2),
    y: Math.round((frame.height - height) / 2),
    width,
    height,
  };
  return { place, zoom: Math.max(1, zoom) };
}
