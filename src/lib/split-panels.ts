import { cornerPlace, SAFE_ZONE } from "./framing";
import type { Corner, VisualSettings } from "./types";

/** The place that one view of a split screen has in the frame. */
export type Panel = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Only of a panel that lies on the other one: how round its corners are. */
  radius?: number;
};
/** How two panels divide the frame. */
export type SplitRoom = Pick<
  VisualSettings,
  | "splitShape"
  | "splitShape2"
  | "splitCorner"
  | "splitCornerSize"
  | "splitCornerShape"
>;
/** What each panel has of the frame at least, in percent. */
export const LEAST_ROOM = 25;
/** Closer than this to the middle, in percent, both have half of the frame. */
const HALVES = 0.5;
/** Shapes are rounded, so a share can seem this much bigger than it is. */
const ROUNDED = 0.005;
/** How big a panel in a corner is, in percent of the frame's short side. */
export const SMALL_PANEL = { size: 36, min: 20, max: 60 } as const;
/** How round it is, in shares of its own side. */
const ROUND = { square: 0.17, circle: 0.5 } as const;
/** What calculations may be off, in pixels. */
const TINY = 1e-6;

/**
 * Stacked panels, or side by side when the output is wider than it is tall. A
 * panel that needs more of the frame than the other one can spare gets all of
 * it, with the other one in a corner on top of it.
 */
export function splitPanels(
  width: number,
  height: number,
  room: SplitRoom = {},
): [Panel, Panel] {
  const { splitShape = 0, splitShape2 = 0 } = room;
  const sideBySide = width > height;
  const all = sideBySide ? width : height;
  const shape = splitShape || splitShape2;
  let first = Math.round(all / 2);
  if (shape) {
    const wanted =
      shape === "frame" ? all : sideBySide ? height * shape : width / shape;
    const least = (all * LEAST_ROOM) / 100;
    if (wanted > all * (1 + ROUNDED) - least) {
      const large = { x: 0, y: 0, width, height };
      const small = smallPanel(width, height, room);
      return splitShape ? [large, small] : [small, large];
    }
    const part = Math.max(least, Math.min(all - least, wanted));
    // Rounding must not show more than what has this shape.
    const own = sideBySide ? Math.floor(part + TINY) : Math.ceil(part - TINY);
    first = splitShape ? own : all - own;
  }
  return sideBySide
    ? [
        { x: 0, y: 0, width: first, height },
        { x: first, y: 0, width: width - first, height },
      ]
    : [
        { x: 0, y: 0, width, height: first },
        { x: 0, y: first, width, height: height - first },
      ];
}

/** Captions need the lower part of a frame, unless there is a lot beside them. */
export const usualCorner = (width: number, height: number): Corner =>
  width > height ? "bottom-right" : "top-right";
function smallPanel(
  width: number,
  height: number,
  {
    splitCorner = usualCorner(width, height),
    splitCornerSize = SMALL_PANEL.size,
    splitCornerShape = "square",
  }: SplitRoom,
): Panel {
  const side = Math.round((Math.min(width, height) * splitCornerSize) / 100);
  const size = { width: side, height: side };
  const { x, y } = cornerPlace(splitCorner, size, width, height);
  // Apps cover both ends of videos that are as tall as a phone.
  const [top, bottom] =
    height > width * 1.5
      ? [SAFE_ZONE.top / 100, 1 - SAFE_ZONE.bottom / 100]
      : [0, 1];
  return {
    ...size,
    x: Math.round(x),
    y: Math.round(Math.max(height * top, Math.min(height * bottom - side, y))),
    radius: Math.round(side * ROUND[splitCornerShape]),
  };
}
/** Which panel lies on the other one, if one of them does. */
export const smallOne = (panels: readonly Panel[]): 0 | 1 | undefined =>
  panels[0].radius ? 0 : panels[1]?.radius ? 1 : undefined;
/** Which panel has a shape of its own, made for a screen, a game or a picture. */
export const shapedOne = ({
  splitShape,
  splitShape2,
}: SplitRoom): 0 | 1 | undefined =>
  splitShape ? 0 : splitShape2 ? 1 : undefined;

/** How much of the frame the first panel has, in percent. */
export function firstShare(
  width: number,
  height: number,
  room: SplitRoom,
): number {
  const [first] = splitPanels(width, height, room);
  return width > height
    ? (first.width / width) * 100
    : (first.height / height) * 100;
}
/**
 * Settings that give the first panel this share of the frame, in percent. In
 * frames of other shapes, the wider one of both keeps showing the same: that is
 * a screen, a game or slides rather than somebody's face.
 */
export function dividedAt(
  width: number,
  height: number,
  percent: number,
): Required<Pick<SplitRoom, "splitShape" | "splitShape2">> {
  const share = Math.max(LEAST_ROOM, Math.min(100 - LEAST_ROOM, percent)) / 100;
  if (Math.abs(share * 100 - 50) < HALVES)
    return { splitShape: 0, splitShape2: 0 };
  const shapes = [share, 1 - share].map((part) => {
    const shape =
      width > height ? (width * part) / height : width / (height * part);
    return Math.round(shape * 10_000) / 10_000;
  });
  return shapes[0] > shapes[1]
    ? { splitShape: shapes[0], splitShape2: 0 }
    : { splitShape: 0, splitShape2: shapes[1] };
}
