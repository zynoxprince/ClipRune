/** What a frame of an MP3 says about itself. */
export type Mp3Frame = {
  /** In bytes, with its header. */
  size: number;
  /** How much it holds of each side. */
  samples: number;
  rate: number;
  sides: number;
};
/** Frames that lie next to each other, a second of them or so. */
export type Mp3Run = { at: number; count: number };
export type Mp3Frames = {
  /** What all of them have in common, except for its size. */
  like: Mp3Frame;
  sizes: number[];
  runs: Mp3Run[];
};

/** In kilobits per second, from the first one that a frame can name. */
const BITRATES = [
  32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const LOWER_BITRATES = [
  8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160,
];
const RATES = [44_100, 48_000, 32_000];
/** No frame is larger, and the header of the next one comes behind it. */
const REACH = 1_441 + 4;
const PIECE_BYTES = 4 * 1024 * 1024;
const FRAMES_PER_RUN = 40;

/** The frame that begins at a place, if there is one. */
export function mp3FrameAt(
  bytes: Uint8Array,
  at: number,
): Mp3Frame | undefined {
  if (bytes[at] !== 0xff || at + 4 > bytes.length) return;
  const second = bytes[at + 1];
  const third = bytes[at + 2];
  // Eleven bits are always set, and two say that it is the third layer.
  if ((second & 0xe6) !== 0xe2) return;
  // 3 is the first version, 2 the second, and 0 an unofficial one after it.
  const version = (second >> 3) & 3;
  if (version === 1) return;
  const isFirst = version === 3;
  const kilobits = (isFirst ? BITRATES : LOWER_BITRATES)[(third >> 4) - 1];
  const rate = RATES[(third >> 2) & 3] / (isFirst ? 1 : version ? 2 : 4);
  if (!kilobits || !rate) return;
  const samples = isFirst ? 1_152 : 576;
  const padding = (third >> 1) & 1;
  return {
    size: Math.floor((samples * kilobits * 125) / rate) + padding,
    samples,
    rate,
    sides: bytes[at + 3] >> 6 === 3 ? 1 : 2,
  };
}

/** Encoders like to begin with a frame that only talks about the others. */
function isAbout(bytes: Uint8Array, at: number, { samples, sides }: Mp3Frame) {
  const [mono, stereo] = samples === 1_152 ? [21, 36] : [13, 21];
  const start = at + (sides === 1 ? mono : stereo);
  const name = String.fromCharCode(...bytes.subarray(start, start + 4));
  return name === "Xing" || name === "Info";
}

/** Where the sound begins, behind titles and covers. */
async function behindTags(file: Blob): Promise<number> {
  let at = 0;
  for (;;) {
    const head = await file.slice(at, at + 10).arrayBuffer();
    const bytes = new Uint8Array(head);
    if (String.fromCharCode(...bytes.subarray(0, 3)) !== "ID3") return at;
    const [size1, size2, size3, size4] = bytes.subarray(6);
    const size = size1 * 2 ** 21 + size2 * 2 ** 14 + size3 * 2 ** 7 + size4;
    // Some have their head once more at the end.
    at += 10 + size + (bytes[5] & 0x10 ? 10 : 0);
  }
}

/** The rate also tells the version, and so how much a frame holds. */
const areAlike = (one: Mp3Frame, other: Mp3Frame) =>
  one.rate === other.rate && one.sides === other.sides;

/**
 * Finds every frame of an MP3, also in files that were put together from
 * several, or that have something else in between. No decoder goes from one kind
 * of frames to another, so if there is an advertisement of another kind in an
 * episode, only the episode counts. The file is only read piece by piece.
 * Without any frame there is nothing.
 */
export async function findMp3Frames(
  file: Blob,
): Promise<Mp3Frames | undefined> {
  /** Everything of one kind, and where the last run of it ends. */
  type Kind = Mp3Frames & { ended: number };
  const kinds: Kind[] = [];
  let kind: Kind | undefined;
  /** What is in memory, and where it begins in the file. */
  let bytes = new Uint8Array();
  let from = 0;
  const frameAt = (at: number) => {
    const frame = mp3FrameAt(bytes, at - from);
    return frame && at + frame.size <= file.size ? frame : undefined;
  };
  let at = await behindTags(file);
  /** Where the next frame begins, unless there is something in between. */
  let next = -1;
  while (at + 4 <= file.size) {
    const until = from + bytes.length;
    if (at + REACH > until && until < file.size) {
      const piece = file.slice(at, at + PIECE_BYTES);
      bytes = new Uint8Array(await piece.arrayBuffer());
      from = at;
    }
    const frame = frameAt(at);
    const end = frame ? at + frame.size : 0;
    const goesOn = at === next && frame && areAlike(frame, kind!.like);
    const then = !goesOn && end < file.size ? frameAt(end) : frame;
    // Anything can look like the beginning of a frame, but not twice in a row.
    if (!frame || !then || !areAlike(frame, then)) {
      // Some frames are one byte shorter than they say.
      at = at === next ? at - 1 : at + 1;
      next = -1;
      continue;
    }
    if (!goesOn) {
      kind = kinds.find(({ like }) => areAlike(like, frame));
      if (!kind)
        kinds.push((kind = { like: frame, sizes: [], runs: [], ended: -1 }));
    }
    const { sizes, runs, ended } = kind!;
    if (!isAbout(bytes, at - from, frame)) {
      const run = runs.at(-1);
      if (run && at === ended && run.count < FRAMES_PER_RUN) run.count++;
      else runs.push({ at, count: 1 });
      sizes.push(frame.size);
      kind!.ended = end;
    }
    at = next = end;
  }
  const [most] = kinds.sort((a, b) => b.sizes.length - a.sizes.length);
  return most?.sizes.length ? most : undefined;
}
