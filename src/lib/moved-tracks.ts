import { MAX_CROP_KEYFRAMES, positionAt } from "./crop-motion";
import { movedTime, runsOf, type Moves, type Place, type Range } from "./moves";
import { rangeAt } from "./parts";
import type { Pictures } from "./pictures";
import { movedAlong } from "./planned-tracks";
import { begin, BOTH_VIEWS, sceneAt, tidyScenes } from "./scenes";
import { MAX_SCENES, sameParts, splitViewAt, standingView } from "./split-view";
import type { CropKeyframe, Project, Scene, VisualSettings } from "./types";

/** Whether anything of a part is seen, so that it matters how. */
type Seen = (place: Range) => boolean;
type Timed = { time: number };
type Track<T extends Timed> = {
  /** What it shows at some moment, where everything was before. */
  at: (time: number) => Omit<T, "time">;
  same: (a: T, b: T) => boolean;
  /** What is seen in a video that has just come in. */
  usual: Omit<T, "time">;
};

/** Everything of a list that belongs to some parts, at its time now. */
function movedInto<T extends Timed>(
  items: readonly T[],
  { before }: Moves,
  run: readonly Place[],
  move = (item: T, time: number): T => ({ ...item, time }),
): T[] {
  return run.flatMap((place) =>
    place.from
      ? items.flatMap((item) =>
          rangeAt(before, item.time) === place.from
            ? [move(item, movedTime(place, item.time))]
            : [],
        )
      : [],
  );
}

/** A point of a movement, or one that is only there for the edge of a part. */
type Entry<T extends Timed> = { point: T; edge?: "seen" | "unseen" };

/**
 * Takes a movement along when the parts of a source change places. In each of
 * them, it shows the same as before, and only comes to rest at the edges. Where
 * parts meet that never have, it jumps from what is seen at the end of the one
 * to the beginning of the other.
 */
function moveTrack<T extends Timed>(
  track: readonly T[],
  moves: Moves,
  seen: Seen,
  { at, same, usual }: Track<T>,
): T[] {
  const runs = runsOf(moves);
  const isSeen = runs.map((run) => run.some(seen));
  const entries = runs.flatMap((run, index): Entry<T>[] => {
    const inside = movedInto(track, moves, run).map((point) => ({ point }));
    const [first, last] = [run[0], run.at(-1)!];
    const edge = (time: number, was?: number): Entry<T> => ({
      point: { ...(was === undefined ? usual : at(was)), time } as T,
      edge: isSeen[index] ? "seen" : "unseen",
    });
    // A jump needs a point on both sides, also where one of them is not seen.
    const opens =
      (isSeen[index] || isSeen[index - 1]) &&
      inside[0]?.point.time !== first.start;
    const closes =
      (isSeen[index] || isSeen[index + 1]) &&
      inside.at(-1)?.point.time !== last.end;
    return [
      ...(opens ? [edge(first.start, first.from?.start)] : []),
      ...inside,
      ...(closes ? [edge(last.end, last.from?.end)] : []),
    ];
  });
  // Nothing has to jump to where nobody looks anymore, or from there.
  while (entries.at(-1)?.edge === "unseen") entries.pop();
  while (entries[0]?.edge === "unseen") entries.shift();
  // Where nothing changes, there is no need to say so.
  for (let index = entries.length - 1; index >= 0; index--) {
    const [last, entry, next] = [-1, 0, 1].map((by) => entries[index + by]);
    const alike = (other?: Entry<T>) =>
      !other || same(other.point, entry.point);
    if (entry.edge && (last || next) && alike(last) && alike(next))
      entries.splice(index, 1);
  }
  const fits = entries.length <= MAX_CROP_KEYFRAMES;
  return entries.filter(({ edge }) => fits || !edge).map(({ point }) => point);
}

/** What the crop, or one view, is aimed at. */
const movePoints = (
  points: readonly CropKeyframe[],
  moves: Moves,
  seen: Seen,
  pictures: Pictures,
  usual = { x: 50, y: 50 },
): CropKeyframe[] =>
  moveTrack(points, moves, seen, {
    at: (time) => positionAt(points, time, pictures),
    same: (a, b) => a.x === b.x && a.y === b.y,
    usual,
  });

/** Whether nothing is different from one of them to the other. */
const isSameLook = (a: Scene, b: Scene) =>
  JSON.stringify({ ...a, time: 0 }) === JSON.stringify({ ...b, time: 0 });
/**
 * What is seen from which moment on. It goes on for as long as parts follow each
 * other like before. In something new, everything is as usual.
 */
function moveScenes(
  scenes: readonly Scene[],
  moves: Moves,
  seen: Seen,
  pictures: Pictures,
): Scene[] {
  const moved = runsOf(moves).reduce<Scene[]>((before, run) => {
    const together = { ...moves, places: run };
    const aimed = (scene: Scene, time: number): Scene => ({
      ...scene,
      time: begin(time),
      ...(scene.points?.length && {
        points: movePoints(scene.points, together, () => true, pictures),
      }),
    });
    const inside = movedInto(scenes, moves, run, aimed);
    const [{ from, start }] = run;
    const since = from && sceneAt(scenes, from.start);
    const first = since ? aimed(since, start) : { ...BOTH_VIEWS, time: start };
    const isNew =
      run.some(seen) &&
      inside[0]?.time !== start &&
      !isSameLook(first, before.at(-1) ?? BOTH_VIEWS);
    return [...before, ...(isNew ? [first] : []), ...inside];
  }, []);
  return tidyScenes(moved).slice(0, MAX_SCENES);
}

const TRACKS = [
  "cropKeyframes",
  "splitKeyframes",
  "cropScenes",
  "splitScenes",
] as const satisfies readonly (keyof VisualSettings)[];
type Tracks = Pick<VisualSettings, (typeof TRACKS)[number]>;

/**
 * Everything in some settings that belongs to moments of the source, where its
 * parts have changed places.
 */
export function movedTracks(
  own: Partial<Tracks>,
  /** These settings together with those that they go by for the rest. */
  settings: Project,
  moves: Moves,
  seen: Seen,
): Partial<Tracks> {
  const { cropX: x, cropY: y = 50 } = settings;
  const { cropKeyframes, splitKeyframes, cropScenes, splitScenes } = own;
  const moved: Tracks = {
    cropKeyframes:
      cropKeyframes &&
      again(cropKeyframes, (track) =>
        movePoints(track, moves, seen, settings, { x, y }),
      ),
    splitKeyframes:
      splitKeyframes &&
      again(splitKeyframes, (track) =>
        moveTrack(track, moves, seen, {
          at: (time) => ({ parts: splitViewAt(settings, time) }),
          same: (a, b) => sameParts(a.parts, b.parts),
          usual: { parts: standingView(settings) },
        }),
      ),
    cropScenes:
      cropScenes &&
      again(cropScenes, (scenes) => moveScenes(scenes, moves, seen, settings)),
    splitScenes:
      splitScenes &&
      again(splitScenes, (scenes) => moveScenes(scenes, moves, seen, settings)),
  };
  return Object.fromEntries(
    TRACKS.flatMap((key) => (moved[key] ? [[key, moved[key]]] : [])),
  );
}
/** Changes a movement, unless it has nothing in it or stays the same. */
function again<T extends Timed>(
  track: T[],
  move: (track: readonly T[]) => T[],
): T[] {
  if (!track.length) return track;
  const moved = movedAlong(track, move);
  return JSON.stringify(moved) === JSON.stringify(track) ? track : moved;
}
