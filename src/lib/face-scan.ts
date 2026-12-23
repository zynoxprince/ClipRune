import type { Face, Look } from "./face-tracks";
import {
  closerRects,
  mergeDetections,
  tileRects,
  type RawDetection,
} from "./face-tiles";
import type { Frame, FrameReader } from "./frame-reader";

/** Often enough to see mouths move. */
export const LOOKS_PER_SECOND = 5;
/** Looks to take, by their number: the first and the last one of a stretch. */
export type Stretch = { first: number; last: number };
export type SeenStretch = Stretch & { looks: Look[]; cuts: number[] };

/** What the models see in a picture. */
type Size = { width: number; height: number };
export type FaceSearch = {
  faces: (image: ImageData) => RawDetection[];
  /** How far the mouth of the face in the middle is open. */
  mouth: (image: ImageData) => number | undefined;
};

/** How often to look for new people, and for small ones if nobody is there. */
const SEARCH_SECONDS = 1;
const CLOSER_SECONDS = 2;
const LONG_AGO = -1_000;
/** Parts of the picture around a face, in face sizes, and their size. */
const AROUND = 2;
const PART_SIZE = 256;

export const timeOfLook = (look: number) => look / LOOKS_PER_SECOND;
export const looksIn = (stretches: readonly Stretch[]) =>
  stretches.reduce((sum, { first, last }) => sum + last - first + 1, 0);

/** Looks through stretches of a video for faces, and for camera cuts. */
export async function* scanFaces(
  reader: Pick<FrameReader, "at" | "between">,
  search: FaceSearch,
  stretches: readonly Stretch[],
  size: Size,
  { onLook, signal }: { onLook: () => void; signal: AbortSignal },
): AsyncGenerator<SeenStretch> {
  const frames = reader.at(
    stretches.flatMap(({ first, last }) =>
      Array.from({ length: last - first + 1 }, (_, at) =>
        timeOfLook(first + at),
      ),
    ),
  );
  try {
    for (const stretch of stretches) {
      const looks: Look[] = [];
      const changes: Change[] = [];
      const watch = createWatch(search, size);
      let before: { time: number; glimpse: Float32Array } | undefined;
      for (let number = stretch.first; number <= stretch.last; number++) {
        // Lets a message arrive that calls it off.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        const { value: frame } = await frames.next();
        signal.throwIfAborted();
        if (frame) {
          const { time, small } = frame;
          const glimpse = glimpseOf(small);
          const change = before ? difference(before.glimpse, glimpse) : 0;
          if (before) changes.push({ from: before.time, to: time, change });
          before = { time, glimpse };
          looks.push({ time, faces: watch(frame, change >= NEW_PICTURE) });
        }
        onLook();
      }
      const cuts: number[] = [];
      for (const { from, to } of suddenChanges(changes)) {
        signal.throwIfAborted();
        const cut = await exactCut(reader, from, to);
        if (cut !== undefined) cuts.push(cut);
      }
      yield { ...stretch, looks, cuts };
    }
  } finally {
    await frames.return(undefined);
  }
}

/** Keeps an eye on everybody who is there, and watches out for others. */
function createWatch(search: FaceSearch, size: Size) {
  let known: Face[] = [];
  let lastSeen = LONG_AGO;
  let searched = LONG_AGO;
  let searchedCloser = LONG_AGO;
  return (frame: Frame, isNewPicture: boolean): Face[] => {
    const { time } = frame;
    const isDue = (last: number, seconds: number) =>
      isNewPicture || time - last >= seconds - 0.01;
    // Somebody who just turned away may be back any moment. The longer nobody
    // comes, the less often it is worth a look.
    const patience = known.length ? SEARCH_SECONDS : searched - lastSeen;
    let faces = isDue(searched, Math.min(SEARCH_SECONDS, patience))
      ? undefined
      : followed(frame, search, known);
    // Mouths tell who of several people talks.
    if (faces && faces.length > 1)
      faces = faces.map((face) => withMouth(frame, search, face));
    if (!faces) {
      searched = time;
      faces = everywhere(frame, search, size);
      if (!faces.some(isConfirmed) && isDue(searchedCloser, CLOSER_SECONDS)) {
        searchedCloser = time;
        faces = closer(frame, search, size, faces);
      }
    }
    if (faces.length) lastSeen = time;
    return (known = faces);
  };
}

/** What is wrong with something that came back from a search, if anything. */
export function seenStretchError(
  { first, last, looks, cuts }: SeenStretch,
  { stretches, width, height }: { stretches: readonly Stretch[] } & Size,
  index: number,
): string | undefined {
  const asked = stretches[index];
  const inOrder = (times: readonly number[]) =>
    times.every(
      (time, at) =>
        time >= timeOfLook(first) &&
        time <= timeOfLook(last) + 1 / LOOKS_PER_SECOND &&
        (!at || time > times[at - 1]),
    );
  const isFace = ({ x, y, width: wide, height: high, mouth }: Face) =>
    wide > 0 &&
    high > 0 &&
    // A face can be partly outside of the picture, but not all of it.
    x < width &&
    y < height &&
    x + wide > 0 &&
    y + high > 0 &&
    (mouth ?? 0) >= 0 &&
    [x, y, wide, high, mouth ?? 0].every(Number.isFinite);
  if (
    first !== asked?.first ||
    last !== asked.last ||
    !inOrder(looks.map(({ time }) => time)) ||
    !inOrder(cuts) ||
    !looks.every(({ faces }) => faces.every(isFace))
  )
    return "The faces in this video could not be read.";
}

/** Looks for faces in all of a picture. Small ones only show in parts of it. */
function everywhere(frame: Frame, search: FaceSearch, size: Size): Face[] {
  const { small } = frame;
  const { width, height } = small;
  const [scaleX, scaleY] = [size.width / width, size.height / height];
  const found = tileRects(width, height).flatMap((tile) => {
    const whole = tile.w === width && tile.h === height;
    return search
      .faces(whole ? small : crop(small, tile))
      .map(({ box, confidence }) => ({
        x: (box.x + tile.x) * scaleX,
        y: (box.y + tile.y) * scaleY,
        width: box.w * scaleX,
        height: box.h * scaleY,
        confidence,
      }));
  });
  return mergeDetections(found).map((face) => withMouth(frame, search, face));
}

/**
 * Somebody on a stage is tiny. Finding them takes many parts of the picture in
 * its full size, so this is only for pictures in which nobody else is seen.
 */
function closer(
  frame: Frame,
  search: FaceSearch,
  size: Size,
  uncertain: readonly Face[],
): Face[] {
  const found = closerRects(size.width, size.height).flatMap(({ x, y, w }) => {
    const scale = w / PART_SIZE;
    return search
      .faces(frame.part(x, y, w, PART_SIZE))
      .map(({ box, confidence }) => ({
        x: x + box.x * scale,
        y: y + box.y * scale,
        width: box.w * scale,
        height: box.h * scale,
        confidence,
      }));
  });
  return mergeDetections([...uncertain, ...found]).map((face) =>
    withMouth(frame, search, face),
  );
}

/** The same faces a moment later, or undefined if one of them is gone. */
function followed(frame: Frame, search: FaceSearch, known: readonly Face[]) {
  const faces: Face[] = [];
  for (const face of known) {
    const { image, x, y, scale } = closeUp(frame, face);
    const best = search
      .faces(image)
      .map((found) => ({ ...found, away: awayFromMiddle(found.box) }))
      .sort((a, b) => a.away - b.away)[0];
    if (!best || best.away > PART_SIZE / AROUND) return;
    faces.push({
      x: x + best.box.x * scale,
      y: y + best.box.y * scale,
      width: best.box.w * scale,
      height: best.box.h * scale,
      confidence: best.confidence,
    });
  }
  return faces;
}
const awayFromMiddle = ({ x, y, w, h }: RawDetection["box"]) =>
  Math.hypot(x + w / 2 - PART_SIZE / 2, y + h / 2 - PART_SIZE / 2);

const withMouth = (frame: Frame, search: FaceSearch, face: Face): Face => ({
  ...face,
  mouth: search.mouth(closeUp(frame, face).image) ?? null,
});
const isConfirmed = ({ mouth }: Face) => typeof mouth === "number";

function closeUp(frame: Frame, face: Face) {
  const side = Math.max(face.width, face.height) * AROUND;
  const x = face.x + (face.width - side) / 2;
  const y = face.y + (face.height - side) / 2;
  const image = frame.part(x, y, side, PART_SIZE);
  return { image, x, y, scale: side / PART_SIZE };
}

function crop(
  image: ImageData,
  { x, y, w, h }: { x: number; y: number; w: number; h: number },
) {
  const part = new ImageData(w, h);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * image.width + x) * 4;
    part.data.set(image.data.subarray(from, from + w * 4), row * w * 4);
  }
  return part;
}

/** Colors of a picture in this many fields, from 0 to 255. */
const COLUMNS = 16;
const ROWS = 9;
/** Pictures that differ by this much on average show something else. */
const NEW_PICTURE = 10;
/** A cut differs a lot more than what moves right before and after it. */
const SUDDEN = 3;

type Change = { from: number; to: number; change: number };

export function glimpseOf({ data, width, height }: ImageData): Float32Array {
  const sums = new Float32Array(COLUMNS * ROWS * 3);
  const counts = new Uint32Array(COLUMNS * ROWS);
  const step = Math.max(1, Math.floor(width / 160));
  for (let y = 0; y < height; y += step) {
    const row = Math.floor((y * ROWS) / height) * COLUMNS;
    for (let x = 0; x < width; x += step) {
      const field = row + Math.floor((x * COLUMNS) / width);
      const at = (y * width + x) * 4;
      sums[field * 3] += data[at];
      sums[field * 3 + 1] += data[at + 1];
      sums[field * 3 + 2] += data[at + 2];
      counts[field]++;
    }
  }
  return sums.map((sum, at) => sum / Math.max(1, counts[Math.floor(at / 3)]));
}
export const difference = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, value, at) => sum + Math.abs(value - b[at]), 0) / a.length;

export const suddenChanges = (changes: readonly Change[]) =>
  changes.filter(({ change }, index) => {
    const beside = [changes[index - 1], changes[index + 1]].flatMap((other) =>
      other ? [other.change] : [],
    );
    // There can be another cut right after this one.
    const calm = beside.length ? Math.min(...beside) : 0;
    return change >= NEW_PICTURE && change >= SUDDEN * calm;
  });

/** The first picture after a camera cut, or nothing if it only moves fast. */
async function exactCut(
  reader: Pick<FrameReader, "between">,
  from: number,
  to: number,
) {
  let before: Float32Array | undefined;
  let all = 0;
  let best = { time: to, change: 0 };
  for await (const { time, small } of reader.between(from, to + 0.001)) {
    const glimpse = glimpseOf(small);
    const change = before ? difference(before, glimpse) : 0;
    all += change;
    if (change > best.change) best = { time, change };
    before = glimpse;
  }
  return best.change >= all / 2 && best.change >= NEW_PICTURE / 2
    ? best.time
    : undefined;
}
