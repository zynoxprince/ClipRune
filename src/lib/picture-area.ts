import { ASPECTS, type Aspect, type Project } from "./types";

export type Area = { x: number; y: number; width: number; height: number };
type Framed = Pick<
  Project,
  | "aspect"
  | "frameMode"
  | "cardShape"
  | "cardSize"
  | "cardPosition"
  | "width"
  | "height"
>;

/** Where a card goes by itself: a title fits above it, and captions below. */
const ROOM = { width: 0.88, top: 0.24, bottom: 0.67 };
/** Apps cover the end of vertical videos, so everything is higher up there. */
const VERTICAL_BOTTOM = 0.62;
export const CARD_DEFAULTS = { shape: "source", size: 100 } as const;

const isCard = ({ frameMode }: Pick<Project, "frameMode">) =>
  frameMode === "card";
/** Width by height of what the video fills when it is cropped. */
export const pictureRatio = (project: Framed): number => {
  if (!isCard(project)) return ASPECTS[project.aspect];
  const { cardShape = CARD_DEFAULTS.shape, width, height } = project;
  return cardShape === "source" ? width / height : ASPECTS[cardShape];
};

/** Whether nothing is cut off, unless somebody zooms in. */
export const showsAll = (project: Framed): boolean =>
  Math.abs(project.width / project.height - pictureRatio(project)) < 0.001;

/** Where cards end that nobody has moved, as a share of the frame's height. */
const bottomOf = (aspect: Aspect) =>
  aspect === "9:16" ? VERTICAL_BOTTOM : ROOM.bottom;

/** The middle of a card, in percent from the top. */
export const cardPosition = ({
  aspect,
  cardPosition,
}: Pick<Project, "aspect" | "cardPosition">) =>
  cardPosition ?? Math.round((ROOM.top + bottomOf(aspect)) * 50);

/** The part of the frame that the video fills when it is cropped. */
export function pictureArea(
  project: Framed,
  width: number,
  height: number,
): Area {
  if (!isCard(project)) return { x: 0, y: 0, width, height };
  const ratio = pictureRatio(project);
  const room = {
    width: width * ROOM.width,
    height: height * (bottomOf(project.aspect) - ROOM.top),
  };
  const usual = Math.min(room.width, room.height * ratio);
  const most = Math.min(width, height * ratio);
  const size = (project.cardSize ?? CARD_DEFAULTS.size) / 100;
  const cardWidth = Math.round(Math.min(most, usual * size));
  const cardHeight = Math.round(Math.min(height, cardWidth / ratio));
  const middle = (height * cardPosition(project)) / 100;
  return {
    x: Math.round((width - cardWidth) / 2),
    y: Math.round(
      Math.max(0, Math.min(height - cardHeight, middle - cardHeight / 2)),
    ),
    width: cardWidth,
    height: cardHeight,
  };
}

/** The part of the frame that the picture covers, if only a part. */
export function coveredArea(
  project: Framed,
  width: number,
  height: number,
): Area {
  if (project.frameMode !== "fit") return pictureArea(project, width, height);
  const ratio = project.width / project.height;
  const shown = {
    width: Math.min(width, height * ratio),
    height: Math.min(height, width / ratio),
  };
  return {
    x: (width - shown.width) / 2,
    y: (height - shown.height) / 2,
    ...shown,
  };
}

/** What is behind a picture that does not fill the frame. */
export const frameBackground = ({
  audioOnly,
  frameMode,
  frameBackground,
}: Pick<Project, "audioOnly" | "frameMode" | "frameBackground">) =>
  frameBackground ?? (audioOnly || frameMode === "card" ? "blur" : "solid");
