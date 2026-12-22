import { cameraPath, type Aim, type Reach } from "./camera-path";
import { positionAt } from "./crop-motion";
import { greatest } from "./face-tracks";
import { frameRect } from "./framing";
import { JUMP } from "./shots";

export type Size = { width: number; height: number };
export type Box = Size & { x: number; y: number };
/** The part of the source that a clip can show at once. */
export type Crop = {
  sourceWidth: number;
  sourceHeight: number;
  /** Width by height of what shows it. */
  ratio: number;
  /** 1 shows as much of the source as fits. */
  zoom?: number;
  /** Where to look when there is nobody, in percent. */
  rest: { x: number; y: number };
};
type Place = { x: number; y: number };
/** What a view shows over time, in pixels of the source. */
export type Shown = { aims: Aim[]; reach: Reach; lens: Lens };
export type Lens = ReturnType<typeof lensFor>;

/** Faces are a little above the middle of a picture. */
const FACE_HEIGHT = 0.4;
const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(high, value));

/** Shows people in a frame of some shape, from a certain distance. */
export function lensFor(
  { sourceWidth, sourceHeight, ratio, zoom = 1, rest }: Crop,
  {
    calm,
    closer = 1,
    faceHeight = FACE_HEIGHT,
  }: {
    /** More than 1 moves less. */
    calm: number;
    /** On top of the zoom that everything has. */
    closer?: number;
    /** Where faces are, as a share from the top. */
    faceHeight?: number;
  },
) {
  const { sw: width, sh: height } = frameRect(
    sourceWidth,
    sourceHeight,
    ratio * 1000,
    1000,
    "fill",
    50,
    50,
    zoom * closer,
  );
  /** The middle of what is shown. It ends where the picture does. */
  const aimedAt = (box: Box): Place => ({
    x: between(width / 2, box.x + box.width / 2, sourceWidth - width / 2),
    y: between(
      height / 2,
      box.y + box.height / 2 + height * (0.5 - faceHeight),
      sourceHeight - height / 2,
    ),
  });
  // A face stays in the picture with some room around, wherever it goes.
  const spare = (room: number, face: number) =>
    Math.max(room * 0.02, Math.min(room * 0.14, (room - face * 1.3) / 2)) *
    Math.min(2, calm);
  const percent = (at: number, part: number, all: number, rest: number) => {
    const way = all - part;
    if (way < 0.5) return rest;
    const share = ((at - part / 2) / way) * 100;
    return Math.round(between(0, share, 100) * 100) / 100;
  };
  return {
    size: { width, height },
    closer,
    aimedAt,
    /** Keeps faces, or what is around several of them, in the picture. */
    follow(faces: readonly { time: number; box: Box }[]): Shown {
      const reach = {
        x: spare(width, greatest(faces.map(({ box }) => box.width))),
        y: spare(height, greatest(faces.map(({ box }) => box.height))),
      };
      const aims = faces.map(({ time, box }) => ({ time, ...aimedAt(box) }));
      return { aims: cameraPath(aims, reach), reach, lens: this };
    },
    /** Stands still around one place, or where somebody has aimed it. */
    standing(
      time: number,
      place: Place = {
        x: width / 2 + ((sourceWidth - width) * rest.x) / 100,
        y: height / 2 + ((sourceHeight - height) * rest.y) / 100,
      },
    ): Shown {
      const x = between(width / 2, place.x, sourceWidth - width / 2);
      const y = between(height / 2, place.y, sourceHeight - height / 2);
      return { aims: [{ time, x, y }], reach: { x: 0, y: 0 }, lens: this };
    },
    /** How far a crop is on its way, from 0 to 100 percent. */
    focus: ({ x, y }: Place) => ({
      x: percent(x, width, sourceWidth, rest.x),
      y: percent(y, height, sourceHeight, rest.y),
    }),
  };
}

/** One view, or two that share the frame, from some moment on. */
export type View = { start: number; shown: readonly Shown[] };
/** Where all views are at one moment. */
export type Step = { time: number; places: (Place & { lens: Lens })[] };

/** Zooms this similar are not worth a jump. */
const SAME_ZOOM = 0.15;

/** Adds what is to be seen next to a path, which jumps there. */
export function moveTo(path: Step[], { shown }: View, start: number) {
  const last = path.at(-1);
  const steps = together(
    shown.map(({ aims, reach, lens }, index) => {
      const was =
        last?.places.length === shown.length ? last.places[index] : undefined;
      const [first] = aims;
      // Something else changed if a face stays about where it was.
      const stays =
        was &&
        aims.every(({ x, y }) => x === first.x && y === first.y) &&
        Math.abs(was.lens.closer / lens.closer - 1) <= SAME_ZOOM &&
        Math.abs(was.x - first.x) <= reach.x / 2 &&
        Math.abs(was.y - first.y) <= reach.y / 2;
      return stays
        ? { lens: was.lens, aims: [{ time: first.time, x: was.x, y: was.y }] }
        : { lens, aims };
    }),
  );
  if (!last) {
    path.push(...steps);
    return;
  }
  if (start - 2 * JUMP > last.time)
    path.push({ ...last, time: start - 2 * JUMP });
  path.push(
    { ...steps[0], time: start - JUMP },
    ...steps.filter(({ time }) => time > start),
  );
}

/** Where several views are whenever one of them changes. */
function together(views: readonly Pick<Shown, "aims" | "lens">[]): Step[] {
  const times = views.flatMap(({ aims }) => aims.map(({ time }) => time));
  return [...new Set(times)]
    .sort((a, b) => a - b)
    .map((time) => ({
      time,
      places: views.map(({ aims, lens }) => ({
        ...positionAt(aims, time),
        lens,
      })),
    }));
}
