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
