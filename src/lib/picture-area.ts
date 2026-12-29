import { captionSpan } from "./caption-render";
import { headlineSpan, type Span } from "./overlay-render";
import type { Pictures } from "./pictures";
import { ASPECTS, isWide, type Aspect, type Project } from "./types";
import { waveHeight, waveStyle } from "./wave-settings";

export type Area = { x: number; y: number; width: number; height: number };
type Shown = Pick<
  Project,
  "aspect" | "frameMode" | "cardShape" | "width" | "height"
>;

export const CARD_SHAPE = "source";
/** How round the corners of a card are, in shares of its short side. */
export const CARD_CORNERS = 0.055;
/** As wide as it can be, in percent of the frame's width. */
const WIDEST = 88;
/** Where cards usually are: a title fits above them, and captions below. */
const ROOM: Span = [24, 67];
/** Apps cover the end of vertical videos, so everything is higher up there. */
const VERTICAL_ROOM: Span = [24, 62];
/** How far down a wave can be when there is something above it. */
const lowestWave = (aspect: Aspect) => (aspect === "9:16" ? 83.5 : 98.5);
/** Between two things that must not touch, in percent of the height. */
export const GAP = 1;
/** A card that would be lower than this has to be below some of the words. */
const LOWEST_CARD = 25;
/**
 * In a wide frame the words are next to a card. All in percent of its width:
 * the margins, and what a card and the words take at least and at most.
 */
const BESIDE = { edge: 5, between: 4.5, card: 44, words: [36, 50] } as const;
const BESIDE_ROOM: Span = [14, 86];

const isCard = ({ frameMode }: Pick<Project, "frameMode">) =>
  frameMode === "card";
/** Width by height of what the video fills when it is cropped. */
export const pictureRatio = (project: Shown): number => {
  if (!isCard(project)) return ASPECTS[project.aspect];
  const { cardShape = CARD_SHAPE, width, height } = project;
  return cardShape === "source" ? width / height : ASPECTS[cardShape];
};

/** Whether nothing is cut off, unless somebody zooms in. */
export const showsAll = (project: Shown): boolean =>
  Math.abs(project.width / project.height - pictureRatio(project)) < 0.001;
/** Whether something is cut off, and one crop for all of the frame decides what. */
export const hasCrop = (
  project: Shown & Pick<Project, "cropZoom" | "demo">,
): boolean => {
  const { frameMode = "fill", cropZoom = 100, demo } = project;
  if (demo || frameMode === "fit" || frameMode === "split") return false;
  return cropZoom > 100 || !showsAll(project);
};

/**
 * What says which picture a crop shows, in a recording with two of them. A card
 * in the shape of the video has both.
 */
export const croppedPictures = (
  project: Project,
  /** A picture has the other half of the frame, so there is no card. */
  half = false,
): Pictures => (isCard(project) && !half && showsAll(project) ? {} : project);

/** Whether the words are next to a card, and not above and below it. */
export const isBeside = (project: Project): boolean =>
  isCard(project) &&
  isWide(project.aspect) &&
  (waveStyle(project) !== "none" ||
    (project.captionStyle !== "none" && project.cues.length > 0));

const usualRoom = (project: Project): Span =>
  isBeside(project)
    ? BESIDE_ROOM
    : project.aspect === "9:16"
      ? VERTICAL_ROOM
      : ROOM;
/** What the title, the captions and a wave leave for a card. */
function freeRoom(project: Project): Span {
  const { aspect } = project;
  const usual = usualRoom(project);
  if (isBeside(project)) return usual;
  const middle = (usual[0] + usual[1]) / 2;
  const words = captionSpan(project);
  const wave = waveStyle(project) === "none" ? 0 : waveHeight(project);
  // It goes below the captions if it can, or else between them and the card.
  const between =
    wave && words && words[1] + wave > lowestWave(aspect) ? wave + GAP : 0;
  const besides = (wave: number) => {
    let [top, bottom] = usual;
    const above = ([from, to]: Span) => (from + to) / 2 < middle;
    const title = headlineSpan(project);
    if (above(title)) top = Math.max(top, title[1] + GAP);
    else bottom = Math.min(bottom, title[0] - GAP);
    if (words && above(words)) top = Math.max(top, words[1] + GAP);
    else if (words) bottom = Math.min(bottom, words[0] - GAP - wave);
    return [top, bottom] satisfies Span;
  };
  return (
    [besides(between), besides(0)].find(
      ([top, bottom]) => bottom - top >= LOWEST_CARD,
    ) ?? usual
  );
}
/** How wide a card is that fills some room, in percent of the height. */
const widthIn = (project: Project, [top, bottom]: Span) =>
  Math.min(
    (isBeside(project) ? BESIDE.card : WIDEST) * ASPECTS[project.aspect],
    (bottom - top) * pictureRatio(project),
  );

/** The middle of a card, in percent from the top. */
export function cardPosition(project: Project): number {
  const { cardPosition = "auto" } = project;
  if (cardPosition !== "auto") return cardPosition;
  const [top, bottom] = freeRoom(project);
  return Math.round((top + bottom) / 2);
}
/** In percent of its usual size. */
export function cardSize(project: Project): number {
  const { cardSize = "auto" } = project;
  if (cardSize !== "auto") return cardSize;
  const usual = widthIn(project, usualRoom(project));
  return Math.floor((100 * widthIn(project, freeRoom(project))) / usual);
}

/** The part of the frame that the video fills when it is cropped. */
export function pictureArea(
  project: Project,
  width: number,
  height: number,
): Area {
  if (!isCard(project)) return { x: 0, y: 0, width, height };
  const ratio = pictureRatio(project);
  const beside = isBeside(project);
  const usual = (height * widthIn(project, usualRoom(project))) / 100;
  const { edge, between, words } = BESIDE;
  const most = beside ? 1 - (2 * edge + between + words[0]) / 100 : 1;
  const cardWidth = Math.round(
    Math.min(most * width, height * ratio, (usual * cardSize(project)) / 100),
  );
  const cardHeight = Math.round(Math.min(height, cardWidth / ratio));
  const middle = (height * cardPosition(project)) / 100;
  const taken = beside
    ? cardWidth + (width * between) / 100 + wordsBeside(cardWidth, width)
    : cardWidth;
  return {
    x: Math.round((width - taken) / 2),
    y: Math.round(
      Math.max(0, Math.min(height - cardHeight, middle - cardHeight / 2)),
    ),
    width: cardWidth,
    height: cardHeight,
  };
}
/** How wide the words next to a card can be. */
const wordsBeside = (cardWidth: number, width: number) => {
  const { edge, between, words } = BESIDE;
  const rest = width * (1 - (2 * edge + between) / 100) - cardWidth;
  return Math.min(rest, (width * words[1]) / 100);
};
/** From where to where words can go: next to a card, or everywhere. */
export function textColumn(
  project: Project,
  width: number,
  height: number,
): Pick<Area, "x" | "width"> {
  if (!isBeside(project)) return { x: 0, width };
  const card = pictureArea(project, width, height);
  return {
    x: card.x + card.width + (width * BESIDE.between) / 100,
    width: wordsBeside(card.width, width),
  };
}

/** The part of the frame that the picture covers, if only a part. */
export function coveredArea(
  project: Project,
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
  frameBackground ?? (frameMode === "fit" && !audioOnly ? "solid" : "blur");
