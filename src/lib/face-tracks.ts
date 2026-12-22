/** A face in the source video, in its pixels. */
export type Face = {
  x: number;
  y: number;
  width: number;
  height: number;
  /** From 0 to 1. */
  confidence: number;
  /**
   * How far the mouth is open, as a share of the height of the face. A second
   * model says so. It answers null where only the first one sees a face.
   */
  mouth?: number | null;
};
/** The faces at one moment. */
export type Look = { time: number; faces: readonly Face[] };
/** Somebody who can be followed through a shot, by the index of each look. */
export type Person = { seen: ReadonlyMap<number, Face>; width: number };

export const middleOf = ({ x, y, width, height }: Face) => ({
  x: x + width / 2,
  y: y + height / 2,
});
export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/** Works for any number of values, unlike `Math.max` with all of them. */
export const greatest = (values: readonly number[]) =>
  values.reduce((most, value) => Math.max(most, value), -Infinity);
export const least = (values: readonly number[]) =>
  values.reduce((fewest, value) => Math.min(fewest, value), Infinity);

/** How far somebody can move right away, and per second, in face widths. */
const REACH = 0.8;
const REACH_PER_SECOND = 1.5;
const MAX_REACH = 2.5;
/** Fewer looks than this are a mistake rather than a person. */
const MIN_LOOKS = 3;
/**
 * Test patterns, foliage or a print on a shirt can look like a face to one of
 * the models, but hardly ever to both. Of a person, the second one only misses
 * the moments in which they turn away.
 */
const CONFIRMED = 0.15;

type Track = { seen: Map<number, Face>; last: Face; time: number };

/**
 * Tells people in one shot apart by where they are. This does not recognize
 * anybody: after a cut, the same person is somebody new.
 */
export function followFaces(looks: readonly Look[]): Person[] {
  const tracks: Track[] = [];
  looks.forEach(({ time, faces }, index) => {
    const pairs = tracks.flatMap((track) =>
      faces.flatMap((face) => {
        const away = distance(track, face, time);
        return away === undefined ? [] : [{ track, face, away }];
      }),
    );
    const taken = new Set<Track | Face>();
    for (const { track, face } of pairs.sort((a, b) => a.away - b.away)) {
      if (taken.has(track) || taken.has(face)) continue;
      taken.add(track).add(face);
      track.seen.set(index, face);
      track.last = face;
      track.time = time;
    }
    for (const face of faces)
      if (!taken.has(face))
        tracks.push({ seen: new Map([[index, face]]), last: face, time });
  });
  const enough = Math.min(MIN_LOOKS, looks.length);
  return tracks
    .filter(({ seen }) => seen.size >= enough && isConfirmed(seen))
    .map(({ seen }) => ({
      seen,
      width: median([...seen.values()].map(({ width }) => width)),
    }));
}

function isConfirmed(seen: ReadonlyMap<number, Face>) {
  const asked = [...seen.values()].filter(({ mouth }) => mouth !== undefined);
  const agreed = asked.filter(({ mouth }) => mouth !== null).length;
  return !asked.length || agreed > asked.length * CONFIRMED;
}

/** In face widths, or nothing when it has to be somebody else. */
function distance({ last, time: before }: Track, face: Face, time: number) {
  const width = Math.max(last.width, face.width);
  if (Math.min(last.width, face.width) < width / 2) return;
  const [from, to] = [middleOf(last), middleOf(face)];
  const away = Math.hypot(to.x - from.x, to.y - from.y) / width;
  const reach = REACH + REACH_PER_SECOND * (time - before);
  return away <= Math.min(MAX_REACH, reach) ? away : undefined;
}
