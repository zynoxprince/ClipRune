import type { Mark } from "./chapters";
import {
  ascii,
  boxAt,
  boxesIn,
  boxesOf,
  joined,
  makeBox,
  shiftChunks,
  u16,
  u32,
  type Box,
  type Bytes,
} from "./mp4-boxes";
import { PROJECT_LIMITS } from "./project-limits";

/** Even the index of a whole day is smaller. */
const MAX_INDEX_BYTES = 64 * 1024 * 1024;
/** Nobody gives a chapter a longer title. */
const MAX_TITLE_BYTES = 4096;
/** An older list only has one byte for its length and for that of a title. */
const SHORT = 255;

const encoder = new TextEncoder();
/** The title of a chapter as a sample of text, which says that it is UTF-8. */
const sampleOf = ({ title }: Mark): Bytes => {
  const text = encoder.encode(title);
  return joined(u16(text.length), text, makeBox("encd", u32(0x100)));
};
/** It is seen from its time on, in milliseconds. */
const inMs = (seconds: number) => Math.round(seconds * 1000);

/** The list that players without QuickTime look for, in steps of 100 ns. */
function shortList(marks: readonly Mark[]): Bytes {
  const some = marks.slice(0, SHORT);
  const rows = some.map(({ time, title }) => {
    // Never ends in the middle of a letter.
    const text = new Uint8Array(SHORT);
    const { written } = encoder.encodeInto(title, text);
    const ticks = inMs(time) * 10_000;
    const start = u32(Math.floor(ticks / 2 ** 32), ticks % 2 ** 32);
    return joined(start, [written], text.subarray(0, written));
  });
  return makeBox("chpl", u32(0x01000000, 0), [some.length], ...rows);
}

const IDENTITY = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
/** A track of text that is never seen itself, one sample for each chapter. */
function titleTrack(
  marks: readonly Mark[],
  {
    id,
    /** The same in units of the movie. */
    length,
    seconds,
    sizes,
    place,
  }: {
    id: number;
    length: number;
    seconds: number;
    sizes: readonly number[];
    place: number;
  },
): Bytes {
  const ends = [...marks.slice(1).map(({ time }) => time), seconds].map(inMs);
  const stays = marks.map(({ time }, index) => ends[index] - inMs(time));
  const style = [...u16(0, 0, 1), 0, 0, ...u32(0)];
  const text = makeBox(
    "text",
    [...u32(0), ...u16(0, 1)],
    [...u32(1), ...u16(0), ...u32(0, 0, 0), ...style],
    makeBox("ftab", u16(1, 1), [0]),
  );
  return makeBox(
    "trak",
    makeBox(
      "tkhd",
      // It belongs to the movie, but is switched off.
      [...u32(2, 0, 0, id, 0, length, 0, 0), ...u32(0, 0)],
      [...IDENTITY, ...u32(0, 0)],
    ),
    makeBox(
      "mdia",
      makeBox("mdhd", u32(0, 0, 0, 1000, inMs(seconds)), u16(0x55c4, 0)),
      makeBox("hdlr", u32(0, 0), ascii("text"), u32(0, 0, 0), [
        ...ascii("Chapters"),
        0,
      ]),
      makeBox(
        "minf",
        makeBox(
          "gmhd",
          makeBox("gmin", u32(0), u16(0x40, 0x8000, 0x8000, 0x8000, 0, 0)),
          makeBox("text", IDENTITY),
        ),
        makeBox("dinf", makeBox("dref", u32(0, 1), makeBox("url ", u32(1)))),
        makeBox(
          "stbl",
          makeBox("stsd", u32(0, 1), text),
          makeBox(
            "stts",
            u32(0, stays.length),
            stays.flatMap((stay) => u32(1, stay)),
          ),
          makeBox("stsc", u32(0, 1, 1, sizes.length, 1)),
          makeBox("stsz", u32(0, 0, sizes.length, ...sizes)),
          makeBox("stco", u32(0, 1, place)),
        ),
      ),
    ),
  );
}

/**
 * The same MP4 or M4A with chapters: as a track of titles for Apple's programs,
 * and as a list for others. Its index has to be in front already. Sound and
 * picture are not copied, a Blob just refers to them.
 */
export async function withMp4Chapters(
  file: Blob,
  /** From its beginning on. */
  marks: readonly Mark[],
  seconds: number,
): Promise<Blob> {
  const boxes = await boxesOf(file);
  const media = boxes.find(({ type }) => type === "mdat");
  const index = boxes.find(({ type }) => type === "moov");
  if (!marks.length || !media || !index || index.start > media.start)
    return file;
  const bytes = new Uint8Array(
    await file.slice(index.start, index.end).arrayBuffer(),
  );
  const view = new DataView(bytes.buffer);
  const inside = { body: index.body - index.start, end: bytes.length };
  const parts = boxesIn(view, inside);
  const header = parts.find(({ type }) => type === "mvhd");
  const main = parts.find(({ type }) => type === "trak");
  const tags = parts.find(({ type }) => type === "udta");
  if (!header || !main || boxAt(view, main, "tref")) return file;

  // The last number of the header is that of the next track.
  const id = view.getUint32(header.end - 4);
  const isLong = view.getUint8(header.body) === 1;
  const length = isLong
    ? Number(view.getBigUint64(header.body + 24))
    : view.getUint32(header.body + 16);
  const samples = marks.map(sampleOf);
  const titles = makeBox("mdat", ...samples);
  const whole = ({ start, end }: Box) => bytes.subarray(start, end);
  const content = ({ body, end }: Box) => bytes.subarray(body, end);
  const build = (place: number) => {
    const track = titleTrack(marks, {
      ...{ id, length, seconds, place },
      sizes: samples.map(({ length }) => length),
    });
    const list = shortList(marks);
    const all = parts.flatMap((part) => {
      if (part === tags) return [];
      if (part !== main) return [whole(part)];
      const reference = makeBox("tref", makeBox("chap", u32(id)));
      const inner = boxesIn(view, main).flatMap((box) =>
        box.type === "mdia" ? [reference, whole(box)] : [whole(box)],
      );
      return [makeBox("trak", ...inner)];
    });
    const about = makeBox("udta", ...(tags ? [content(tags)] : []), list);
    return makeBox("moov", ...all, track, about);
  };
  // Where the titles are has no influence on how large all of it is.
  const added = build(0).length - bytes.length;
  if (!shiftChunks(view, inside, media, added + titles.length)) return file;
  view.setUint32(header.end - 4, id + 1);
  return new Blob(
    [
      file.slice(0, index.start),
      build(index.end + added + 8),
      titles,
      file.slice(index.end),
    ],
    { type: file.type },
  );
}

const decodeText = (bytes: Uint8Array) => {
  const [first, second] = bytes;
  const isWide =
    (first === 0xfe && second === 0xff) || (first === 0xff && second === 0xfe);
  return new TextDecoder(
    isWide ? (first === 0xfe ? "utf-16be" : "utf-16le") : "utf-8",
  )
    .decode(bytes)
    .trim();
};

/** The chapters that an MP4, M4A or MOV has, in one way or the other. */
export async function mp4Chapters(file: Blob): Promise<Mark[]> {
  const index = (await boxesOf(file)).find(({ type }) => type === "moov");
  if (!index || index.end - index.start > MAX_INDEX_BYTES) return [];
  const view = new DataView(
    await file.slice(index.start, index.end).arrayBuffer(),
  );
  const movie = {
    ...index,
    start: 0,
    body: index.body - index.start,
    end: view.byteLength,
  };
  const tracks = boxesIn(view, movie).filter(({ type }) => type === "trak");
  const wanted = tracks.flatMap((track) => {
    const chapters = boxAt(view, track, "tref", "chap");
    return chapters ? numbersIn(view, chapters.body, chapters.end) : [];
  });
  // Some have pictures for their chapters, too.
  const titles = tracks.find(
    (track) => wanted.includes(idOf(view, track)) && isText(view, track),
  );
  const found = titles && (await titlesIn(file, view, titles));
  return found?.length ? found : inShortList(view, movie);
}

const numbersIn = (view: DataView, from: number, to: number) =>
  Array.from({ length: Math.floor((to - from) / 4) }, (_, index) =>
    view.getUint32(from + index * 4),
  );
function idOf(view: DataView, track: Box): number {
  const header = boxAt(view, track, "tkhd");
  if (!header) return 0;
  return view.getUint32(header.body + (view.getUint8(header.body) ? 20 : 12));
}
const isText = (view: DataView, track: Box) => {
  const handler = boxAt(view, track, "mdia", "hdlr");
  const kind = handler && view.getUint32(handler.body + 8);
  return kind === 0x74657874 /* text */ || kind === 0x7362746c; /* sbtl */
};

async function titlesIn(
  file: Blob,
  view: DataView,
  track: Box,
): Promise<Mark[]> {
  const table = (name: string) =>
    boxAt(view, track, "mdia", "minf", "stbl", name);
  const header = boxAt(view, track, "mdia", "mdhd");
  const [times, sizes, runs] = ["stts", "stsz", "stsc"].map(table);
  const places = table("stco") ?? table("co64");
  if (!header || !times || !sizes || !runs || !places) return [];
  const scale = view.getUint32(
    header.body + (view.getUint8(header.body) ? 20 : 12),
  );
  const count = Math.min(
    view.getUint32(sizes.body + 8),
    PROJECT_LIMITS.chapters,
  );
  const sameSize = view.getUint32(sizes.body + 4);
  const starts = numbersIn(view, times.body + 8, times.end);
  const rows = numbersIn(view, runs.body + 8, runs.end);
  const isWide = places.type === "co64";
  const chunks = view.getUint32(places.body + 4);

  const marks: Mark[] = [];
  let sample = 0;
  let time = 0;
  for (let chunk = 0, row = 0; chunk < chunks && sample < count; chunk++) {
    // Each row says from which chunk on there are so many samples in one.
    while (row + 3 < rows.length && rows[row + 3] <= chunk + 1) row += 3;
    let place = isWide
      ? Number(view.getBigUint64(places.body + 8 + chunk * 8))
      : view.getUint32(places.body + 8 + chunk * 4);
    for (let i = 0; i < rows[row + 1] && sample < count; i++, sample++) {
      const size = sameSize || view.getUint32(sizes.body + 12 + sample * 4);
      const bytes = new Uint8Array(
        await file
          .slice(place, place + Math.min(size, MAX_TITLE_BYTES))
          .arrayBuffer(),
      );
      const length = bytes[0] * 256 + bytes[1];
      marks.push({
        time: time / scale,
        title: decodeText(bytes.subarray(2, 2 + length)),
      });
      place += size;
      // The first of these rows is about so many samples that are as long.
      time += starts[1] ?? 0;
      if (!--starts[0]) starts.splice(0, 2);
    }
  }
  return marks;
}

function inShortList(view: DataView, movie: Box): Mark[] {
  const list = boxAt(view, movie, "udta", "chpl");
  if (!list) return [];
  let at = list.body + (view.getUint8(list.body) ? 8 : 4);
  const count = view.getUint8(at++);
  return Array.from({ length: count }, () => {
    const time = Number(view.getBigUint64(at)) / 1e7;
    const length = view.getUint8(at + 8);
    const from = view.byteOffset + at + 9;
    at += 9 + length;
    if (at > list.end) throw new Error("This list is not whole.");
    return {
      time,
      title: decodeText(new Uint8Array(view.buffer, from, length)),
    };
  });
}
