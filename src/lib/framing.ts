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
export type Panel = { x: number; y: number; width: number; height: number };
/** Stacked panels, or side by side when the output is wider than it is tall. */
export function splitPanels(width: number, height: number): [Panel, Panel] {
  if (width > height) {
    const half = Math.round(width / 2);
    return [
      { x: 0, y: 0, width: half, height },
      { x: half, y: 0, width: width - half, height },
    ];
  }
  const half = Math.round(height / 2);
  return [
    { x: 0, y: 0, width, height: half },
    { x: 0, y: half, width, height: height - half },
  ];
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
