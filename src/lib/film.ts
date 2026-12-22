import type { TimelineView } from "./timeline";

type Size = { width: number; height: number };

/** The strip of pictures on the timeline, in CSS pixels. */
export const FILM_HEIGHT = 30;
/** Upright pictures are cropped to this, or there would be far too many. */
const MIN_PICTURE_WIDTH = 40;
/** Many videos begin with a fade from black, which says nothing about them. */
const FADE_IN = 0.5;

/**
 * Seconds between two pictures of the strip. It is always a power of two, so
 * half of them can stay when somebody zooms.
 */
export function filmStep(
  view: TimelineView,
  width: number,
  /** Width by height of the video. */
  ratio: number,
): number {
  const picture = Math.max(MIN_PICTURE_WIDTH, FILM_HEIGHT * ratio);
  const seconds = ((view.end - view.start) * picture) / width;
  return 2 ** Math.round(Math.log2(seconds));
}

export type FilmPicture = {
  /** Where it begins on the timeline. */
  start: number;
  /** The moment that it shows. */
  time: number;
};

/** The pictures that cover a view. Scrolling never changes any of them. */
export function filmPictures(view: TimelineView, step: number): FilmPicture[] {
  const pictures: FilmPicture[] = [];
  for (let i = Math.floor(view.start / step); i * step < view.end; i++)
    pictures.push({
      start: i * step,
      time: i ? i * step : Math.min(FADE_IN, step / 2),
    });
  return pictures;
}

/** Every fourth one first, so that there is an overview at once. */
export function coarseFirst(
  pictures: readonly FilmPicture[],
  step: number,
): FilmPicture[] {
  const rank = ({ start }: FilmPicture) => {
    const index = Math.round(start / step);
    return index % 4 === 0 ? 0 : index % 2 === 0 ? 1 : 2;
  };
  return [0, 1, 2].flatMap((wanted) =>
    pictures.filter((picture) => rank(picture) === wanted),
  );
}

/** The picture that was taken closest to a moment. */
export function closestStill<T>(
  stills: ReadonlyMap<number, T | null>,
  time: number,
): T | undefined {
  let best: T | undefined;
  let distance = Infinity;
  for (const [at, still] of stills) {
    const away = Math.abs(at - time);
    if (!still || away >= distance) continue;
    best = still;
    distance = away;
  }
  return best;
}

/** The part of a picture that fills a box. Heads are above its middle. */
export function fillingPart(picture: Size, box: Size) {
  const scale = Math.max(
    box.width / picture.width,
    box.height / picture.height,
  );
  const width = box.width / scale;
  const height = box.height / scale;
  return {
    x: (picture.width - width) / 2,
    y: (picture.height - height) * 0.3,
    width,
    height,
  };
}
