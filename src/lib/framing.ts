import type { Corner } from "./types";

export type FrameRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
};
export function frameRect(
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
  mode: "fill" | "fit",
  cropX = 50,
  cropY = 50,
  /** 1 shows as much of the source as fits; 2 shows half of it, twice as big. */
  zoom = 1,
): FrameRect {
  if (mode === "fit") {
    const scale = Math.min(width / sourceWidth, height / sourceHeight);
    const dw = sourceWidth * scale,
      dh = sourceHeight * scale;
    return {
      sx: 0,
      sy: 0,
      sw: sourceWidth,
      sh: sourceHeight,
      dx: (width - dw) / 2,
      dy: (height - dh) / 2,
      dw,
      dh,
    };
  }
  const scale =
      Math.max(width / sourceWidth, height / sourceHeight) * Math.max(1, zoom),
    sw = width / scale,
    sh = height / scale;
  return {
    sx: ((sourceWidth - sw) * Math.max(0, Math.min(100, cropX))) / 100,
    sy: ((sourceHeight - sh) * Math.max(0, Math.min(100, cropY))) / 100,
    sw,
    sh,
    dx: 0,
    dy: 0,
    dw: width,
    dh: height,
  };
}
/** Two-person default: the left and right sides of a wide shot. */
export const SPLIT_FOCUS = { x: 20, y: 50, x2: 80, y2: 50 } as const;
/**
 * Roughly what short-video apps cover with their own buttons and text, in
 * percent of a vertical frame. It differs between apps and changes over time.
 */
export const SAFE_ZONE = { top: 12, right: 13, bottom: 20, left: 5.5 } as const;
/** How far corner marks stay away from the edges, in parts of the short side. */
export const CORNER_MARGIN = 0.045;
/** Where something of this size goes in a corner. */
export function cornerPlace(
  corner: Corner,
  size: { width: number; height: number },
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const margin = Math.min(width, height) * CORNER_MARGIN;
  const [vertical, horizontal] = corner.split("-");
  return {
    ...size,
    x: horizontal === "left" ? margin : width - margin - size.width,
    y: vertical === "top" ? margin : height - margin - size.height,
  };
}
/** Push in on the middle of an existing crop without moving its centre. */
export function zoomFrameRect(rect: FrameRect, zoom: number): FrameRect {
  if (zoom <= 1) return rect;
  const sw = rect.sw / zoom,
    sh = rect.sh / zoom;
  return {
    ...rect,
    sx: rect.sx + (rect.sw - sw) / 2,
    sy: rect.sy + (rect.sh - sh) / 2,
    sw,
    sh,
  };
}
