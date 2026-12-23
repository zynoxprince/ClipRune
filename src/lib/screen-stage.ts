import { captionSpan } from "./caption-render";
import { zoomOn, type Part, type Stage } from "./direct-screen";
import { cropRect, moveWithin, pictureSpan, type Pictures } from "./pictures";
import { frameSize } from "./reframe";
import { BOTH_VIEWS, type View } from "./scenes";
import { splitPanels, type Panel } from "./split-panels";
import { closeness, standingView } from "./split-view";
import type { Project, Scene, SplitPart } from "./types";
import { viewsAt } from "./views";

/** Where a screen is seen, and how scenes say what they show of it. */
export type ScreenStage = Stage & {
  /** Where it is aimed as usual, and what says which picture that is. */
  focus: SplitPart;
  pictures: Pictures;
  /** The zoom of a scene that shows the most that there is room for. */
  full: number;
};

/** A closer look has to show this many pixels of the video across. */
const SHARP = 560;
const CLOSEST = 2.4;
const ALL: Part = { x: 0, y: 0, width: 1, height: 1 };

/** One view of a split screen, and what is in front of it. */
export function stageOf(
  styled: Project,
  view: View,
  /** There are captions, which can be in front of it. */
  captioned = false,
): ScreenStage {
  const { width, height } = frameSize(styled);
  const panels = splitPanels(width, height, styled);
  const place = panels[view];
  const other = panels[1 - view];
  const focus = standingView(styled)[view];
  return {
    ...stageIn(styled, styled, place, focus, closeness(styled, focus)),
    ...(other.radius && { covered: inShares(other, place) }),
    ...(captioned && { words: wordsIn(styled, place, height) }),
  };
}
/** Something in a frame, as shares of a place in the same frame. */
const inShares = (part: Part, place: Part): Part => ({
  x: (part.x - place.x) / place.width,
  y: (part.y - place.y) / place.height,
  width: part.width / place.width,
  height: part.height / place.height,
});
/** Where captions are in front of a place in a frame of this height. */
function wordsIn(
  styled: Project,
  place: Part,
  height: number,
): Part | undefined {
  const span = captionSpan(styled);
  if (!span) return;
  const [top, bottom] = span.map((share) => (share * height) / 100);
  if (bottom <= place.y || top >= place.y + place.height) return;
  // They can be shorter than the place is wide, but nobody knows when.
  return inShares({ ...place, y: top, height: bottom - top }, place);
}

/** The only view in all other layouts. */
export function stageAlone(styled: Project, captioned = false): ScreenStage {
  const frame = frameSize(styled);
  const [view] = viewsAt(styled, 0, frame, { scene: BOTH_VIEWS });
  const { place, focus, zoom, pictures } = view;
  const isWhole = styled.frameMode === "fit";
  const seen = isWhole ? { ...frame, x: 0, y: 0 } : place;
  const words = captioned && { words: wordsIn(styled, seen, frame.height) };
  if (!isWhole)
    return { ...stageIn(styled, pictures, place, focus, zoom), ...words };
  const { width } = pictureSpan(pictures, styled.width, focus.x);
  const [across, down] = [frame.width / width, frame.height / styled.height];
  const [fits, fills] = [Math.min(across, down), Math.max(across, down)];
  // Closer looks take the room around it first.
  const most = { width: across / fits, height: down / fits };
  return {
    ...{ usual: ALL, most, focus, pictures: only(pictures) },
    closest: closest(most.width * width, fills / fits),
    full: (100 * fits) / fills,
    ...words,
  };
}

/** A view that always fills its place. */
function stageIn(
  styled: Project,
  pictures: Pictures,
  place: Panel,
  focus: SplitPart,
  zoom: number,
): ScreenStage {
  const span = pictureSpan(pictures, styled.width, focus.x);
  const seenAt = (zoom: number): Part => {
    const { sx, sy, sw, sh } = cropRect(pictures, styled, place, focus, zoom);
    return {
      x: (sx - span.left) / span.width,
      y: sy / styled.height,
      width: sw / span.width,
      height: sh / styled.height,
    };
  };
  const most = seenAt(1);
  return {
    ...{ usual: seenAt(zoom), most, focus, pictures: only(pictures) },
    closest: closest(most.width * span.width),
    full: 100,
  };
}
/** Plans are made again when a stage changes, and not with every text. */
const only = ({ cameraAt }: Pictures): Pictures => ({ cameraAt });
/** So many times closer it still looks sharp, and has filled the frame. */
const closest = (pixels: number, filled = 1) =>
  Math.max(1, Math.min(Math.max(CLOSEST, filled), pixels / SHARP));

/** How a scene looks at a part of the screen. */
export function aimed(
  part: Part,
  stage: ScreenStage,
  time: number,
): Pick<Scene, "zoom" | "points"> {
  const { full, focus, pictures } = stage;
  const round = (value: number) => Math.round(value * 100) / 100;
  /** Positions are shares of the way that a view can go. */
  const position = (start: number, size: number) =>
    size < 1 ? round((start / (1 - size)) * 100) : 50;
  const x = moveWithin(pictures, focus.x, () => position(part.x, part.width));
  return {
    zoom: round(full * zoomOn(part, stage)),
    points: [{ time, x: round(x), y: position(part.y, part.height) }],
  };
}
