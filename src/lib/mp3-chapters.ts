import type { Mark } from "./chapters";
import { ascii, joined, u16, u32, type Bytes } from "./mp4-boxes";

/** The head of what is in front of the sound: its kind, version and size. */
const HEAD = 10;
/** Covers are the largest things in there. */
const MAX_TAG_BYTES = 64 * 1024 * 1024;
/** Nobody gives a chapter a longer title. */
const MAX_TITLE_BYTES = 4096;
/** A table of contents counts its rows in one byte. */
const MOST_ROWS = 255;
/** Says that a chapter only goes by times, not by places in the file. */
const NO_PLACE = 0xffffffff;

/** Numbers without the highest bit of each byte, which only sound may have. */
const sizeIn = (bytes: Uint8Array, at: number) =>
  (bytes[at] << 21) |
  (bytes[at + 1] << 14) |
  (bytes[at + 2] << 7) |
  bytes[at + 3];
const sizeOut = (size: number) =>
  [21, 14, 7, 0].map((shift) => (size >>> shift) & 127);

/** One entry of version 3, which more programs know than its successor. */
const frame = (name: string, ...content: readonly ArrayLike<number>[]) => {
  const body = joined(...content);
  return joined(ascii(name), u32(body.length), u16(0), body);
};
function titleFrame(title: string): Bytes {
  // Programs from before Unicode still understand plain letters.
  if (/^[\x20-\x7e]*$/.test(title))
    return frame("TIT2", [0], ascii(title), [0]);
  const letters = Array.from({ length: title.length }, (_, index) => {
    const code = title.charCodeAt(index);
    return [code & 255, code >>> 8];
  });
  return frame("TIT2", [1, 0xff, 0xfe], letters.flat(), [0, 0]);
}

/**
 * The same MP3 with chapters in the tag that is in front of its sound. The
 * sound is not copied, a Blob just refers to it.
 */
export async function withMp3Chapters(
  file: Blob,
  /** From its beginning on. */
  marks: readonly Mark[],
  seconds: number,
): Promise<Blob> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const hasTag = isTag(head);
  // Only those are changed that ClipRune writes itself.
  if (!marks.length || (hasTag && (head[3] !== 3 || head[5]))) return file;
  const starts = [...marks.map(({ time }) => time), seconds].map((time) =>
    Math.round(time * 1000),
  );
  const names = marks.map((_, index) => [...ascii(`ch${index}`), 0]);
  const listed = names.slice(0, MOST_ROWS);
  const frames = joined(
    // All of what is said, in the order in which it is said.
    frame("CTOC", ascii("toc"), [0, 3, listed.length], listed.flat()),
    ...marks.map(({ title }, index) =>
      frame(
        "CHAP",
        names[index],
        u32(starts[index], starts[index + 1], NO_PLACE, NO_PLACE),
        titleFrame(title),
      ),
    ),
  );
  const size = (hasTag ? sizeIn(head, 6) : 0) + frames.length;
  return new Blob(
    [
      joined(ascii("ID3"), [3, 0, 0], sizeOut(size), frames),
      hasTag ? file.slice(HEAD) : file,
    ],
    { type: file.type },
  );
}
const isTag = (head: Uint8Array) =>
  String.fromCharCode(...head.subarray(0, 3)) === "ID3";

/** Takes out the zeros that keep players from taking text for sound. */
const synchronized = (bytes: Uint8Array) =>
  bytes.filter((byte, index) => byte || bytes[index - 1] !== 0xff);

type Frame = { name: string; body: Uint8Array };
/** All entries that somebody can read. */
function framesIn(bytes: Uint8Array, version: number): Frame[] {
  const frames: Frame[] = [];
  let at = 0;
  // Behind the last one there may be room for more.
  while (at + HEAD < bytes.length && bytes[at]) {
    const name = String.fromCharCode(...bytes.subarray(at, at + 4));
    const sizes = bytes.subarray(at + 4, at + 8);
    // Some programs write the sizes of version 4 as in version 3.
    const size =
      version === 4 && sizes.every((byte) => byte < 128)
        ? sizeIn(sizes, 0)
        : new DataView(sizes.slice().buffer).getUint32(0);
    const flags = bytes[at + 9];
    let body = bytes.subarray(at + HEAD, at + HEAD + size);
    at += HEAD + size;
    if (version === 3) {
      // Compressed, encrypted, or a part of a group.
      if (flags & 0xe0) continue;
    } else {
      if (flags & 0x4c) continue;
      if (flags & 1) body = body.subarray(4);
      if (flags & 2) body = synchronized(body);
    }
    frames.push({ name, body });
  }
  return frames;
}
const ENCODINGS = ["windows-1252", "utf-16", "utf-16be", "utf-8"];
function textIn(body: Uint8Array): string {
  const [encoding] = body;
  const text = body.subarray(1, MAX_TITLE_BYTES);
  const isLarge = encoding === 1 && text[0] === 0xfe && text[1] === 0xff;
  return new TextDecoder(isLarge ? "utf-16be" : ENCODINGS[encoding])
    .decode(text)
    .replace(/\0[^]*$/, "")
    .trim();
}

/** The chapters that an MP3 has, as podcast apps show them. */
export async function mp3Chapters(file: Blob): Promise<Mark[]> {
  const head = new Uint8Array(await file.slice(0, HEAD).arrayBuffer());
  const [version, flags] = [head[3], head[5]];
  const size = sizeIn(head, 6);
  if (!isTag(head) || version < 3 || version > 4 || size > MAX_TAG_BYTES)
    return [];
  let bytes = new Uint8Array(await file.slice(HEAD, HEAD + size).arrayBuffer());
  if (version === 3 && flags & 0x80) bytes = synchronized(bytes);
  if (flags & 0x40)
    bytes = bytes.subarray(
      version === 4
        ? sizeIn(bytes, 0)
        : new DataView(bytes.slice(0, 4).buffer).getUint32(0) + 4,
    );
  return framesIn(bytes, version).flatMap(({ name, body }) => {
    if (name !== "CHAP") return [];
    const end = body.indexOf(0) + 1;
    if (!end || body.length < end + 16) return [];
    const start = new DataView(body.slice(end, end + 4).buffer).getUint32(0);
    // It says where it is in the file instead, which nobody does.
    if (start === NO_PLACE) return [];
    const title = framesIn(body.subarray(end + 16), version).find(
      ({ name }) => name === "TIT2",
    );
    return [{ time: start / 1000, title: title ? textIn(title.body) : "" }];
  });
}
