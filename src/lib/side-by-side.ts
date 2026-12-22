import { frameRect, type FrameRect } from "./framing";

type Size = { width: number; height: number };
/** A video with a screen on the left, and a camera's picture on the right. */
export type SideBySide = Size & {
  /** How wide the screen is, in pixels. */
  screen: number;
};

/** Both pictures are this high, and that of the camera is as wide. */
const HIGH = 900;
/** Encoders work in blocks, so colors keep to their side of the border. */
const BLOCK = 16;
/** Even narrower windows and wider screens get some black around them. */
const NARROWEST = 0.5;
const WIDEST = 2.4;
/** A screen this close to the shape of its place can fill it. */
const ALIKE = 0.02;

/**
 * Room for all of a screen with somebody's face next to it, in about as many
 * pixels as a video in full HD. A split screen can show both of them later.
 */
export function sideBySide({ width, height }: Size): SideBySide {
  const shape = Math.max(NARROWEST, Math.min(WIDEST, width / height));
  const screen = Math.round((HIGH * shape) / BLOCK) * BLOCK;
  return { width: screen + HIGH, height: HIGH, screen };
}

/** Where a picture goes: all of a screen, and as much of a camera as fits. */
export function sidePlace(
  side: "screen" | "camera",
  { width, height }: Size,
  { width: all, height: high, screen }: SideBySide,
): FrameRect & { left: number; wide: number } {
  const [left, wide] = side === "screen" ? [0, screen] : [screen, all - screen];
  const alike = Math.abs((width / height / wide) * high - 1) < ALIKE;
  const mode = side === "screen" && !alike ? "fit" : "fill";
  const rect = frameRect(width, height, wide, high, mode);
  return { ...rect, dx: rect.dx + left, left, wide };
}

export type SideBySideRequest = {
  screen: ReadableStream<VideoFrame>;
  camera: ReadableStream<VideoFrame>;
  output: WritableStream<VideoFrame>;
};
