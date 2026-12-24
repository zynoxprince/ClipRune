import { createFourier } from "./fourier";
import type { Fit } from "./sound-fit";
import {
  HEARD_BAND,
  readTinyWave,
  TINY_RATE,
  type TinyWave,
} from "./tiny-wave";

/** So much is compared at once, about half a second of it. */
const WINDOW = 4096;
const SECONDS = WINDOW / TINY_RATE;
/** With this many of them, even what is far away in a noisy place is clear. */
const WINDOWS = 80;
/** So many samples at both ends of it are faded in and out. */
const FADE = WINDOW / 16;
/** Clocks change while they get warm, so nobody is asked for longer at once. */
const LONG = 180;
/** In how many places of a long recording. */
const PLACES = 5;
/** What gets louder is noticed a little later in a room, in seconds. */
const LATE = 0.01;
/** So far on both sides of there the exact place is looked for. */
const REACH = Math.round(0.04 * TINY_RATE);
const WIDTH = 2 * REACH + 1;
/** How far a clock may be off, for every second and all in all. */
const DRIFT = 0.0004;
const MOST_DRIFT = 0.018;
/** How far a place has to stand out. Chance hardly ever gives more than 5. */
const CLEAR = 7;
/** What is so near is an echo of a table or a wall, and no other place. */
const NEAR = 0.005 * TINY_RATE;
/** Another place may not fit nearly as well, as they do in a steady tone. */
export const ALIKE = 0.7;
/** Whatever is this much weaker than the other sound is a rounding error. */
const NOTHING = 1e-9;

/** How well two pieces agree, for each lag from `-REACH` to `REACH`. */
type Agreed = Float32Array;
/** One of them, and how far it is between the first one and the last. */
type Piece = { share: number; agreed: Agreed };
/** A place on which the waves agree, and how far it stands out. */
export type Clear = { fit: Fit; height: number };

/** If a steady tone ended all of a sudden, two of them had that in common. */
function fade(piece: Float64Array) {
  for (let index = 0; index < FADE; index++) {
    const level = Math.sin((Math.PI / 2) * ((index + 0.5) / FADE)) ** 2;
    piece[index] *= level;
    piece[piece.length - 1 - index] *= level;
  }
}

/** Compares pieces of two sounds, given where they begin in both. */
function createComparison(video: TinyWave, recording: TinyWave) {
  const length = 2 * WINDOW;
  const transform = createFourier(length);
  const real = new Float64Array(length);
  const imaginary = new Float64Array(length);
  const own = real.subarray(REACH, REACH + WINDOW);
  const other = imaginary.subarray(0, WINDOW + 2 * REACH);
  const [low, high] = HEARD_BAND.map((frequency) =>
    Math.round((frequency / TINY_RATE) * length),
  );

  return (first: number, otherFirst: number): Agreed => {
    real.fill(0);
    imaginary.fill(0);
    readTinyWave(video, first, own);
    readTinyWave(recording, otherFirst - REACH, other);
    fade(own);
    fade(other);
    // Both share one transform, and are taken apart behind it.
    transform(real, imaginary);
    for (let index = 0; index <= length / 2; index++) {
      const mirrored = (length - index) % length;
      let x = 0;
      let y = 0;
      if (index >= low && index <= high) {
        const a = real[index] + real[mirrored];
        const b = imaginary[index] - imaginary[mirrored];
        const c = imaginary[index] + imaginary[mirrored];
        const d = real[mirrored] - real[index];
        x = c * a + d * b;
        y = d * a - c * b;
        // Each frequency counts the same, however loud a voice or a room has
        // it. That way they only agree where all of the wave is the same.
        const size = Math.sqrt(x * x + y * y);
        const isHeard = size > NOTHING * (a * a + b * b + c * c + d * d);
        x = isHeard ? x / size : 0;
        y = isHeard ? y / size : 0;
      }
      real[index] = real[mirrored] = x;
      imaginary[index] = y;
      imaginary[mirrored] = -y;
    }
    transform(imaginary, real);
    return Float32Array.from(
      { length: WIDTH },
      (_, place) => real[(place - REACH + length) % length],
    );
  };
}

/** How much more than the others a piece lags, if the last one does by `slope`. */
const lagOf = ({ share }: Piece, slope: number) =>
  Math.round(slope * (share - 0.5));

/** What all pieces agree on, if the last one lags by `slope` more samples. */
function together(pieces: readonly Piece[], slope: number, total: Agreed) {
  total.fill(0);
  for (const piece of pieces) {
    const { agreed } = piece;
    const shift = lagOf(piece, slope);
    const last = Math.min(WIDTH, WIDTH - shift);
    for (let lag = Math.max(0, -shift); lag < last; lag++)
      total[lag] += agreed[lag + shift];
  }
  // Some microphones hear everything upside down.
  for (let lag = 0; lag < WIDTH; lag++) total[lag] = Math.abs(total[lag]);
  return total;
}

/**
 * How many samples the first and the last piece lag behind, at the only pace and
 * the only place where nearly all of them agree. Nothing if there is none.
 */
function clearest(pieces: readonly Piece[], steepest: number) {
  const total = new Float32Array(WIDTH);
  let best = { most: 0, lag: 0, slope: 0 };
  let squares = 0;
  for (let slope = -steepest; slope <= steepest; slope++)
    for (const [lag, most] of together(pieces, slope, total).entries()) {
      squares += most ** 2;
      if (most > best.most) best = { most, lag, slope };
    }
  const { most, lag, slope } = best;
  const chance = Math.sqrt(squares / (WIDTH * (2 * steepest + 1)));
  // One clap is much like another one. So no single moment may decide.
  const strongest = pieces.reduce((all, piece) => {
    const own = piece.agreed[lag + lagOf(piece, slope)] ?? 0;
    return Math.max(all, Math.abs(own));
  }, 0);
  const height = (most - strongest) / chance;
  if (!(height >= CLEAR)) return;
  together(pieces, slope, total);
  const elsewhere = total.reduce(
    (all, value, place) =>
      Math.abs(place - lag) > NEAR ? Math.max(all, value) : all,
    0,
  );
  if (elsewhere > ALIKE * most) return;
  // Between samples, it is where a parabola through three of them is highest.
  const [before = 0, after = 0] = [total[lag - 1], total[lag + 1]];
  const exactly =
    lag - REACH + (before - after) / (2 * (before - 2 * most + after));
  return { lags: [exactly - slope / 2, exactly + slope / 2], height };
}

/**
 * Compares the waves of two sounds at a place where one of them may be in the
 * other. They only agree if it is the very same sound, and then they tell where
 * it is to a fraction of a thousandth of a second. When something gets louder
 * says that to a few hundredths, as it is noticed later in a noisy room.
 */
export function createWaveFit(video: TinyWave, recording: TinyWave) {
  const compared = createComparison(video, recording);

  /** Nothing where no place is clear, or where several are. */
  return (nearly: Fit): Clear | undefined => {
    const { start, end, from, pace } = nearly;
    const seconds = end - start;
    const long = Math.min(LONG, seconds);
    const places = Math.min(PLACES, Math.ceil(seconds / LONG));
    const windows = Math.max(1, Math.min(WINDOWS, Math.floor(long / SECONDS)));
    let highest = 0;

    /** Moments of the video, and how much later the recording has them. */
    const points = Array.from({ length: places }, (_, place) => {
      const begins =
        start + (place * (seconds - long)) / Math.max(1, places - 1);
      const pieces = Array.from({ length: windows }, (_, window) => {
        const share = windows > 1 ? window / (windows - 1) : 0.5;
        const first = Math.round(
          (begins + share * (long - SECONDS)) * TINY_RATE,
        );
        const time = first / TINY_RATE;
        const expected = from + (time - start) * pace + LATE;
        const agreed = compared(first, Math.round(expected * TINY_RATE));
        return { share, time, agreed };
      });
      const times = [pieces[0].time, pieces[windows - 1].time];
      const drift = Math.min(MOST_DRIFT, DRIFT * (times[1] - times[0]));
      const clear = clearest(pieces, Math.round(drift * TINY_RATE));
      if (!clear) return [];
      highest = Math.max(highest, clear.height);
      return clear.lags.map((lag, index) => ({
        time: times[index],
        later: LATE + lag / TINY_RATE,
      }));
    }).flat();
    if (!points.length) return;

    // The line through all of them. A single moment says nothing about paces.
    const mean = (of: (point: (typeof points)[number]) => number) =>
      points.reduce((sum, point) => sum + of(point), 0) / points.length;
    const time = mean((point) => point.time);
    const later = mean((point) => point.later);
    const around = mean((point) => (point.time - time) ** 2);
    const faster =
      around && mean((point) => (point.time - time) * point.later) / around;
    return {
      height: highest,
      fit: {
        ...{ start, end, pace: pace + faster },
        from: from + later + faster * (start - time),
      },
    };
  };
}
