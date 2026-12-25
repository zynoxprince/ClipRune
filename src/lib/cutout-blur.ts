import type { Size } from "./cutout-mask";

/** A small picture, with four numbers from 0 to 255 for each of its points. */
export type SmallPicture = Size & { data: Uint8ClampedArray<ArrayBuffer> };

/** Three means over squares look like one round blur. They reach this far. */
const REACH = 3;
const TIMES = 3;
/** So wide is that blur, in points of the small picture. */
const SPREAD = Math.sqrt(((2 * REACH + 1) ** 2 - 1) / 4);
/** Smaller pictures than half of a big one are blurry enough in any case. */
const LEAST_SHRINKING = 2;
/** From here on, every other point tells enough. */
const ROUGH = 4;
/** Where nothing counts, this much of everything does. */
const TINY = 1 / 1024;

/** What is behind people, soft and without any of their colors. */
export const softBackground = (
  picture: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  size: Size,
  /** How soft it is, in points of the picture. */
  spread: number,
): SmallPicture =>
  soften(picture, mask, size, spread, (opacity) =>
    Math.max(0, 1 - opacity / FAINT),
  );
/** Points with more than this much of a person have colors of both. */
const FAINT = 64;

/**
 * The colors that people have right behind their outline, spread over it: what
 * was behind them shines through there, and would be seen on anything else.
 */
export const softPeople = (
  picture: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  size: Size,
): SmallPicture =>
  soften(
    picture,
    mask,
    size,
    0,
    (opacity) => Math.max(0, (opacity - SURE) / (255 - SURE)),
    (opacity) => 255 * Math.min(1, (255 - opacity) / (255 - SURE)),
  );
/** From here on, only a person is seen. */
const SURE = 215;

/**
 * A soft and small copy of a picture in which some of its points count more
 * than others.
 */
function soften(
  picture: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  { width, height }: Size,
  /** How far colors spread, in points of the picture. */
  spread: number,
  /** What a point counts, by how much of it is a person, from 0 to 255. */
  counts: (opacity: number) => number,
  /** The opacity of the copy, by the same. */
  opacityOf: (opacity: number) => number = () => 255,
): SmallPicture {
  const shrinking = Math.max(LEAST_SHRINKING, spread / SPREAD);
  const small = {
    width: Math.max(1, Math.round(width / shrinking)),
    height: Math.max(1, Math.round(height / shrinking)),
  };
  const count = small.width * small.height;
  /** Red, green and blue as often as they count, and how often that is. */
  const sums = new Float32Array(count * 4);
  const opacity = new Float32Array(count);
  const points = new Float32Array(count);
  const weights = Float32Array.from(
    { length: 256 },
    (_, opacity) => counts(opacity) + TINY,
  );
  const step = shrinking >= ROUGH ? 2 : 1;
  const columns = Int32Array.from({ length: width }, (_, x) =>
    Math.floor((x * small.width) / width),
  );
  for (let y = 0; y < height; y += step) {
    const row = Math.floor((y * small.height) / height) * small.width;
    for (let x = 0, at = y * width * 4; x < width; x += step, at += 4 * step) {
      const to = row + columns[x];
      const share = mask[at + 3];
      const weight = weights[share];
      sums[to * 4] += picture[at] * weight;
      sums[to * 4 + 1] += picture[at + 1] * weight;
      sums[to * 4 + 2] += picture[at + 2] * weight;
      sums[to * 4 + 3] += weight;
      opacity[to] += share;
      points[to]++;
    }
  }
  const across = new Float32Array(count * 4);
  const line = small.width * 4;
  for (let time = 0; time < TIMES; time++) {
    meansAlong(sums, across, small.height, small.width, 4, line);
    meansAlong(across, sums, small.width, small.height, line, 4);
  }
  const data = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const all = sums[i * 4 + 3];
    data[i * 4] = sums[i * 4] / all;
    data[i * 4 + 1] = sums[i * 4 + 1] / all;
    data[i * 4 + 2] = sums[i * 4 + 2] / all;
    data[i * 4 + 3] = opacityOf(opacity[i] / points[i]);
  }
  return { ...small, data };
}

/** Means over neighbors in a line, for many lines and four numbers at once. */
function meansAlong(
  from: Float32Array,
  to: Float32Array,
  lines: number,
  length: number,
  /** How far apart neighbors are, and lines. */
  each: number,
  line: number,
) {
  for (let index = 0; index < lines; index++) {
    const first = index * line;
    for (let part = 0; part < 4; part++) {
      const start = first + part;
      const [least, most] = [from[start], from[start + (length - 1) * each]];
      // Beyond its ends, a line goes on as it ends.
      let sum = least * (REACH + 1);
      for (let i = 0; i < REACH; i++)
        sum += i < length ? from[start + i * each] : most;
      for (let i = 0; i < length; i++) {
        const comes = i + REACH;
        const goes = i - REACH - 1;
        sum += comes < length ? from[start + comes * each] : most;
        sum -= goes >= 0 ? from[start + goes * each] : least;
        to[start + i * each] = sum / (2 * REACH + 1);
      }
    }
  }
}
