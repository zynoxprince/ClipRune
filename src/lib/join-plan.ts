import type { Project } from "./types";

type Size = Pick<Project, "width" | "height">;
/** What decides how some videos become one. */
export type JoinFacts = Size & {
  duration: number;
  /**
   * How its pictures are encoded. Those that say the same can follow each other
   * in one file. Absent if they cannot be moved without being encoded anew.
   */
  encoding?: string;
};

/** More than this helps nobody: exports have 1080 lines at most. */
const MOST_PIXELS = 2560 * 1440;
/** Shapes that differ by less than this are the same, cut off a bit. */
const SAME_SHAPE = 0.03;
const shapeOf = ({ width, height }: Size) => width / height;
/** Whether a picture fills a frame, apart from an edge that nobody misses. */
export const fillsFrame = (picture: Size, frame: Size) =>
  Math.abs(Math.log(shapeOf(picture) / shapeOf(frame))) < SAME_SHAPE;
/** Encoders want whole pairs of pixels. */
const even = (length: number) => Math.max(2, 2 * Math.round(length / 2));

/** Pictures can stay as they are if all of them were made in the same way. */
export const canCopy = (videos: readonly JoinFacts[], like?: Size) =>
  videos.every(
    ({ encoding }) => encoding !== undefined && encoding === videos[0].encoding,
  ) &&
  (!like || fillsFrame(videos[0], like));

const pixelsIn = ({ width, height }: Size) => width * height;
/** A picture that is larger than this many times is worth a larger frame. */
const LARGER = 1.1;
/**
 * The frame that all videos fit into: the shape that is seen for the longest
 * time, as large as the largest of them.
 */
export function frameFor(
  videos: readonly JoinFacts[],
  /** Somebody has worked in this one already, so its shape stays as it is. */
  like?: Size,
): Size {
  const alike = (video: Size) =>
    videos.filter((other) => fillsFrame(other, video));
  const seconds = (video: Size) =>
    alike(video).reduce((sum, { duration }) => sum + duration, 0);
  const usual = like ?? [...videos].sort((a, b) => seconds(b) - seconds(a))[0];
  const [largest = usual] = alike(usual).sort(
    (a, b) => pixelsIn(b) - pixelsIn(a),
  );
  const growth = like && Math.sqrt(pixelsIn(largest) / pixelsIn(like));
  const { width, height } =
    !like || !growth
      ? largest
      : growth < LARGER
        ? like
        : { width: like.width * growth, height: like.height * growth };
  const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (width * height)));
  return { width: even(width * scale), height: even(height * scale) };
}

/** Below this share, it is not worth keeping some pictures as they are. */
const WORTH_IT = 0.2;
/**
 * How most of the videos are encoded that have the size of the frame, if only
 * the others need to be made anew then.
 */
export function usualEncoding(
  videos: readonly JoinFacts[],
  { width, height }: Size,
): string | undefined {
  const seconds = new Map<string, number>();
  let all = 0;
  for (const video of videos) {
    const { encoding, duration } = video;
    all += duration;
    if (encoding && video.width === width && video.height === height)
      seconds.set(encoding, (seconds.get(encoding) ?? 0) + duration);
  }
  const [most] = [...seconds].sort(([, a], [, b]) => b - a);
  return most && most[1] >= all * WORTH_IT ? most[0] : undefined;
}

/** Bits for each pixel of each picture, so that nobody sees a difference. */
const BITS_PER_PIXEL = 0.2;
const PICTURES_PER_SECOND = 30;
/** What a file may take, with some room below what browsers can store. */
const MOST_BYTES = 6 * 1024 ** 3;
/** How much a second of it gets, so that long ones can still be stored. */
export function bitrateFor({ width, height }: Size, seconds: number) {
  const wanted = width * height * PICTURES_PER_SECOND * BITS_PER_PIXEL;
  return Math.round(Math.min(wanted, (MOST_BYTES * 8) / seconds));
}
