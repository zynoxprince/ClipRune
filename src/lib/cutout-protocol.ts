import type { Size } from "./cutout-mask";
import type { Area, Whereabouts } from "./cutout-people";

/** What is wanted of a picture, besides where people are in it. */
export type CutoutWishes = {
  /**
   * What is behind them, so soft that this share of the longest side runs
   * together.
   */
  blur?: number;
  /** The colors that they have at their outline. */
  rim?: boolean;
};
export type CutoutRequest = CutoutWishes & {
  id: number;
  picture: ImageBitmap;
  /** The picture before has nothing to do with it. */
  isNew: boolean;
};
/** What is known about a picture. All parts of it are as wide and as high. */
export type CutoutParts<Picture = ImageBitmap> = {
  people: Whereabouts;
  /** How much of each point is a person, as its opacity. */
  mask: Picture & Size;
  /** Both are smaller, and there if somebody has wished for them. */
  behind?: Picture & Size;
  rim?: Picture & Size;
};
export type CutoutAnswer =
  /** Everything is loaded. */
  | { type: "ready" }
  | ({ type: "cut"; id: number } & CutoutParts)
  | { type: "failed"; message: string };

/** People who were cut out of a picture, or of a part of it. */
export type Cutout = CutoutParts & {
  /** That part, in shares of the picture. */
  area: Area;
};
/** Its pictures are big, so they should not lie around until somebody cleans up. */
export function closeCutout({ mask, behind, rim }: Cutout) {
  for (const picture of [mask, behind, rim]) picture?.close();
}
/** A picture together with the people in it. */
export type CutPicture = {
  picture: HTMLCanvasElement;
  cutout: Cutout;
  /** When it began, in seconds of the video. */
  pictureTime: number;
};
