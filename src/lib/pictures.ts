import { frameRect, type FrameRect } from "./framing";
import type { Project } from "./types";

/**
 * Some recordings have two pictures next to each other: a screen, and whoever
 * talks about it. A crop of such a video shows one of them, and never a piece
 * of both. Horizontal positions below 50 % go across the screen then, and those
 * from there on across the camera.
 */
export type Picture = "screen" | "camera";
/** Says where a video has its second picture, if it has one. */
export type Pictures = Pick<Project, "cameraAt">;
type Size = { width: number; height: number };

const BORDER = 50;
/** The last position on the screen, as exact as positions are stored. */
const LAST = 49.9;
/** Where they meet, colors run into each other. In shares of the width. */
const BLEED = 0.0008;

export const pictureAt = (x: number): Picture =>
  x < BORDER ? "screen" : "camera";
/** Whether these positions are in different pictures, with no way in between. */
export const areApart = ({ cameraAt }: Pictures, a: number, b: number) =>
  cameraAt !== undefined && pictureAt(a) !== pictureAt(b);

/** How far across its own picture a position is, in percent. */
export const within = ({ cameraAt }: Pictures, x: number): number =>
  cameraAt === undefined ? x : (x < BORDER ? x : x - BORDER) * 2;
/** The position that is this far across a picture. */
export const across = (picture: Picture, percent: number): number =>
  picture === "camera" ? BORDER + percent / 2 : Math.min(LAST, percent / 2);
/** Changes a position, but not which picture it is in. */
export const moveWithin = (
  pictures: Pictures,
  x: number,
  change: (percent: number) => number,
): number =>
  pictures.cameraAt === undefined
    ? change(x)
    : across(pictureAt(x), change(within(pictures, x)));

/** The part of a video this wide that has the picture of a position. */
export function pictureSpan(
  { cameraAt }: Pictures,
  width: number,
  x: number,
): { left: number; width: number } {
  if (cameraAt === undefined) return { left: 0, width };
  const [border, bleed] = [width * cameraAt, width * BLEED];
  return pictureAt(x) === "screen"
    ? { left: 0, width: border - bleed }
    : { left: border + bleed, width: width - border - bleed };
}

/** What a view of this shape shows of a video, aimed at a position. */
export function cropRect(
  pictures: Pictures,
  video: Size,
  { width, height }: Size,
  focus: { x: number; y: number },
  zoom = 1,
): FrameRect {
  const span = pictureSpan(pictures, video.width, focus.x);
  const rect = frameRect(
    span.width,
    video.height,
    width,
    height,
    "fill",
    within(pictures, focus.x),
    focus.y,
    zoom,
  );
  return { ...rect, sx: span.left + rect.sx };
}

/** How big a view is, and how many times bigger than needed its picture. */
export type Shown = Size & { zoom: number };
/** Moves a focus so that a view keeps its middle when it changes. */
export const keepMiddle =
  (video: Size, pictures: Pictures, before: Shown, after: Shown) =>
  <T extends { x: number; y: number }>(focus: T): T => {
    const [was, is] = [before, after].map((view) =>
      cropRect(pictures, video, view, focus, view.zoom),
    );
    const { width } = pictureSpan(pictures, video.width, focus.x);
    return {
      ...focus,
      x: moveWithin(pictures, focus.x, aimedAlong(width, was.sw, is.sw)),
      y: aimedAlong(video.height, was.sh, is.sh)(focus.y),
    };
  };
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
