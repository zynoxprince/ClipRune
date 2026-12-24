import { findMp3Frames, type Mp3Frames } from "./mp3-frames";

type Bytes = ArrayLike<number>;

/** The largest number that a length or a time can be here. */
const LARGEST = 2 ** 32 - 1;
const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value)];
const u64 = (value: number) => [
  ...u32(value / 2 ** 32),
  ...u32(value % 2 ** 32),
];
const zeros = (count: number) => new Uint8Array(count);
const letters = (text: string) => Array.from(text, (one) => one.charCodeAt(0));
/** Nothing is turned or moved. */
const MATRIX = [2 ** 16, 0, 0, 0, 2 ** 16, 0, 0, 0, 2 ** 30].flatMap((value) =>
  u32(value),
);

function box(type: string, ...parts: Bytes[]) {
  const size = parts.reduce((sum, { length }) => sum + length, 8);
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of [u32(size), letters(type), ...parts]) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}
/** With a version, which is always the first, and with flags. */
const fullBox = (type: string, flags: number, ...parts: Bytes[]) =>
  box(type, u32(flags), ...parts);
/** With as many rows of numbers as it says itself. */
function table(type: string, rows: number, values: Bytes, ...before: Bytes[]) {
  const list = new DataView(new ArrayBuffer(values.length * 4));
  for (let index = 0; index < values.length; index++)
    list.setUint32(index * 4, values[index]);
  const bytes = new Uint8Array(list.buffer);
  return fullBox(type, 0, ...before, u32(rows), bytes);
}

/** What decoders have to know before the first frame. */
function description({ like, sizes }: Mp3Frames) {
  const { rate, sides, samples } = like;
  const bytes = sizes.reduce((sum, size) => sum + size, 0);
  const bitrate = Math.round((bytes * 8 * rate) / (sizes.length * samples));
  const config = [
    // MPEG-1 audio, as a stream of sound, with buffers of any size.
    ...[0x6b, 0x15, 0, 0, 0],
    ...[...u32(bitrate), ...u32(bitrate)],
  ];
  const stream = [...u16(1), 0, 4, config.length, ...config, 6, 1, 2];
  const sound = box(
    "mp4a",
    [...zeros(6), ...u16(1), ...zeros(8)],
    [...u16(sides), ...u16(16), ...u32(0), ...u16(rate), ...u16(0)],
    fullBox("esds", 0, [3, stream.length, ...stream]),
  );
  return fullBox("stsd", 0, u32(1), sound);
}

/** The index of a file whose first frame begins at a place. */
function movieOf(frames: Mp3Frames, start: number) {
  const { like, sizes, runs } = frames;
  const { rate, samples } = like;
  const count = sizes.length;
  const length = count * samples;
  const chunks = runs.flatMap((run, index) =>
    run.count === runs[index - 1]?.count ? [] : [[index + 1, run.count, 1]],
  );
  const places = runs.flatMap(({ at }) => {
    const place = start + at - runs[0].at;
    return [Math.floor(place / 2 ** 32), place % 2 ** 32];
  });
  const times = [...u32(0), ...u32(0)];
  const samplesOf = box(
    "stbl",
    description(frames),
    table("stts", 1, [count, samples]),
    table("stsc", chunks.length, chunks.flat()),
    table("stsz", count, sizes, u32(0)),
    table("co64", runs.length, places),
  );
  const itself = fullBox("url ", 1);
  const media = box(
    "mdia",
    fullBox("mdhd", 0, times, u32(rate), u32(length), u16(0x55c4), u16(0)),
    fullBox("hdlr", 0, u32(0), letters("soun"), zeros(13)),
    box(
      "minf",
      fullBox("smhd", 0, u32(0)),
      box("dinf", fullBox("dref", 0, u32(1), itself)),
      samplesOf,
    ),
  );
  return box(
    "moov",
    fullBox(
      "mvhd",
      0,
      ...[times, u32(rate), u32(length), u32(2 ** 16), u16(256)],
      ...[zeros(10), MATRIX, zeros(24), u32(2)],
    ),
    box(
      "trak",
      fullBox(
        "tkhd",
        3,
        ...[times, u32(1), u32(0), u32(length), zeros(8)],
        ...[u16(0), u16(1), u16(256), u16(0), MATRIX, zeros(8)],
      ),
      media,
    ),
  );
}

/**
 * The same sound in a file that lists where everything is. An MP3 says that
 * nowhere, so browsers guess and are off by seconds. Nothing is decoded or
 * copied for that, a Blob just refers to the frames that are there. Files that
 * are not what they seem to be give nothing.
 */
export async function indexedMp3(file: Blob): Promise<Blob | undefined> {
  const frames = await findMp3Frames(file);
  if (!frames) return;
  const { like, sizes, runs } = frames;
  if (sizes.length * like.samples > LARGEST) return;
  const start = runs[0].at;
  const sound = file.slice(start);
  const kind = box("ftyp", letters("isom"), u32(512), letters("isomiso2mp41"));
  const head = [...u32(1), ...letters("mdat"), ...u64(sound.size + 16)];
  // It is as long as it will be, whatever it says.
  const { length } = movieOf(frames, 0);
  const index = movieOf(frames, kind.length + length + head.length);
  return new Blob([kind, index, new Uint8Array(head), sound], {
    type: "audio/mp4",
  });
}
