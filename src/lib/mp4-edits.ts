import { boxAt, boxesIn, movieOf, nameAt, type Box } from "./mp4-boxes";

/** How much of a picture or a sound is played. */
export type Played =
  /** All of it, from some moment on. */
  | "whole"
  /** There is more of it, but the film ends before that. */
  | "ended"
  /** Something else is left out, while the film goes on. */
  | "cut";
export type Edits = { picture: Played; sound: Played };

/** What the handlers of tracks are called. */
const KINDS: Readonly<Record<string, keyof Edits>> = {
  vide: "picture",
  soun: "sound",
};
/** Nobody misses less than that. Encoders fill up what they have to write. */
const NOTICED = 0.1;
/** Programs count in steps of their own. */
const ROUNDED = 0.01;

/**
 * Programs can cut a movie without touching what is in it: they only write down
 * which parts of it should be played. Players keep to that. Whoever reads the
 * rest of the file finds everything that somebody wanted to have out of it.
 */
export async function editsOf(file: Blob): Promise<Edits> {
  // Whatever is no movie, or a strange one, has no such list.
  const tracks = await tracksIn(file).catch(() => []);
  const end = Math.max(...tracks.map((track) => track.end));
  const played = (kind: keyof Edits): Played => {
    const some = tracks.filter((track) => track.kind === kind);
    const isLeftOut = ({ isCut, hasMore, ...track }: Track) =>
      isCut || (hasMore && track.end < end - NOTICED);
    if (some.some(isLeftOut)) return "cut";
    return some.some(({ hasMore }) => hasMore) ? "ended" : "whole";
  };
  return { picture: played("picture"), sound: played("sound") };
}

type Track = {
  kind: keyof Edits;
  /** When it is over, in seconds. */
  end: number;
  /** There is more of it behind that. */
  hasMore: boolean;
  /** It jumps, or goes on at another speed. */
  isCut: boolean;
};
async function tracksIn(file: Blob): Promise<Track[]> {
  const index = await movieOf(file);
  if (!index) return [];
  const { view, movie } = index;
  const header = boxAt(view, movie, "mvhd");
  return boxesIn(view, movie).flatMap((track) => {
    const handler = boxAt(view, track, "mdia", "hdlr");
    const media = boxAt(view, track, "mdia", "mdhd");
    const kind = handler && KINDS[nameAt(view, handler.body + 8)];
    if (!kind || !media || !header) return [];
    const { scale, seconds } = lengthIn(view, media);
    const list = boxAt(view, track, "edts", "elst");
    const parts = list
      ? partsIn(view, list, { film: lengthIn(view, header).scale, scale })
      : [];
    return [{ kind, ...playedOf(parts, seconds) }];
  });
}

/** How a header counts, and how long everything is; 0 if it does not know. */
function lengthIn(view: DataView, { body }: Box) {
  const isLong = view.getUint8(body) === 1;
  const at = body + (isLong ? 20 : 12);
  const scale = view.getUint32(at);
  const length = isLong
    ? Number(view.getBigInt64(at + 4))
    : view.getUint32(at + 4);
  const isKnown = length > 0 && length !== 2 ** 32 - 1;
  return { scale, seconds: isKnown ? length / scale : 0 };
}

/** A while in the film, and what is played then. All times are in seconds. */
type Part = {
  at: number;
  seconds: number;
  /** Where it begins in the track. Nothing is played if that is negative. */
  from: number;
  isUsualSpeed: boolean;
};
function partsIn(
  view: DataView,
  { body, end }: Box,
  scales: { film: number; scale: number },
): Part[] {
  const isLong = view.getUint8(body) === 1;
  const size = isLong ? 20 : 12;
  const count = Math.min(
    view.getUint32(body + 4),
    Math.floor((end - body - 8) / size),
  );
  let at = 0;
  return Array.from({ length: count }, (_, index) => {
    const row = body + 8 + index * size;
    const [length, from] = isLong
      ? [view.getBigUint64(row), view.getBigInt64(row + 8)]
      : [view.getUint32(row), view.getInt32(row + 4)];
    const seconds = Number(length) / scales.film;
    at += seconds;
    return {
      ...{ at: at - seconds, seconds, from: Number(from) / scales.scale },
      isUsualSpeed: view.getInt32(row + size - 4) === 1 << 16,
    };
  });
}

function playedOf(parts: readonly Part[], length: number) {
  const isPlayed = ({ from }: Part) => from >= 0;
  // It can begin later, or be over before the film is.
  const first = parts.findIndex(isPlayed);
  const last = parts.findLastIndex(isPlayed);
  if (!parts.length) return { end: length, hasMore: false, isCut: false };
  if (first < 0) return { end: 0, hasMore: true, isCut: true };
  const { at, from, ...final } = parts[last];
  // Movies that were being recorded did not know yet how long they get.
  const seconds = final.seconds || Math.max(0, length - from);
  const ahead = parts[first].from - parts[first].at;
  return {
    end: at + seconds,
    hasMore: from + seconds < length - NOTICED,
    // Nothing between two parts is as far from there as another moment is.
    isCut: parts
      .slice(first, last + 1)
      .some(
        (part) =>
          !part.isUsualSpeed || Math.abs(part.from - part.at - ahead) > ROUNDED,
      ),
  };
}
