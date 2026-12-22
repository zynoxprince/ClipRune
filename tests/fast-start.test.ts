import { describe, expect, it, vi } from "vitest";
import { fastStart } from "../src/lib/fast-start";

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const u32 = (value: number) => [
  value >>> 24,
  (value >>> 16) & 255,
  (value >>> 8) & 255,
  value & 255,
];
const u64 = (value: number) => [
  ...u32(Math.floor(value / 2 ** 32)),
  ...u32(value % 2 ** 32),
];
const box = (type: string, ...content: number[][]) => {
  const body = content.flat();
  return [...u32(body.length + 8), ...ascii(type), ...body];
};
/** As encoders write it when they do not know the size in advance. */
const longBox = (type: string, body: number[]) => [
  ...u32(1),
  ...ascii(type),
  ...u64(body.length + 16),
  ...body,
];
const track = (table: number[]) =>
  box(
    "trak",
    box("tkhd", u32(0)),
    box("mdia", box("minf", box("stbl", box("stts", u32(0)), table))),
  );
const stco = (...places: number[]) =>
  box("stco", u32(0), u32(places.length), ...places.map(u32));
const co64 = (...places: number[]) =>
  box("co64", u32(0), u32(places.length), ...places.map(u64));
const blob = (...parts: number[][]) =>
  new Blob([new Uint8Array(parts.flat())], { type: "video/mp4" });
const read = async (file: Blob) =>
  new DataView(await file.arrayBuffer()) as DataView<ArrayBuffer>;
const typesOf = (view: DataView) => {
  const types = [];
  for (let at = 0; at < view.byteLength;) {
    const size = view.getUint32(at);
    types.push(
      String.fromCharCode(
        ...[4, 5, 6, 7].map((offset) => view.getUint8(at + offset)),
      ),
    );
    at += size === 1 ? Number(view.getBigUint64(at + 8)) : size;
  }
  return types;
};

const ftyp = box("ftyp", ascii("isom"));
const samples = [11, 12, 13, 21, 22, 31];
const media = longBox("mdat", samples);
/** Where the samples start: behind the file type and the head of the data. */
const first = ftyp.length + 16;

describe("moving the index of an MP4 to its front", () => {
  it("keeps every sample where the index says it is", async () => {
    const index = box(
      "moov",
      box("mvhd", u32(0)),
      track(stco(first, first + 5)),
      track(co64(first + 3)),
    );
    const moved = await fastStart(blob(ftyp, media, index));
    const view = await read(moved);
    expect(moved.type).toBe("video/mp4");
    expect(typesOf(view)).toEqual(["ftyp", "moov", "mdat"]);
    expect(view.byteLength).toBe(ftyp.length + media.length + index.length);
    const bytes = new Uint8Array(view.buffer);
    const find = (type: string) =>
      bytes.findIndex((_, at) =>
        ascii(type).every((letter, i) => bytes[at + i] === letter),
      ) + 4;
    const narrow = find("stco"),
      wide = find("co64");
    expect(view.getUint32(narrow + 4)).toBe(2);
    expect(bytes[view.getUint32(narrow + 8)]).toBe(11);
    expect(bytes[view.getUint32(narrow + 12)]).toBe(31);
    expect(bytes[Number(view.getBigUint64(wide + 8))]).toBe(21);
  });

  it("does not read the picture and sound for that", async () => {
    const file = blob(ftyp, media, box("moov", track(stco(first))));
    const slice = vi.spyOn(file, "slice");
    const whole = vi.spyOn(file, "arrayBuffer");
    await fastStart(file);
    expect(whole).not.toHaveBeenCalled();
    const reads = slice.mock.calls.filter(
      ([from = 0, to = file.size]) => from <= first && to > first + 1,
    );
    // The only slice around the samples refers to all of them, unread.
    expect(reads).toEqual([[ftyp.length, ftyp.length + media.length]]);
  });

  it.each([
    [
      "its index is in front already",
      [ftyp, box("moov", track(stco(9))), media],
    ],
    ["it has no index", [ftyp, media]],
    ["it is no MP4", [[26, 69, 223, 163, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]],
    [
      "it is cut off",
      [ftyp, media, box("moov", track(stco(first))).slice(0, -6)],
    ],
    [
      "an entry is not in the media data",
      [ftyp, media, box("moov", track(stco(first, 3)))],
    ],
    [
      "a table lies about its length",
      [
        ftyp,
        media,
        box("moov", track(box("stco", u32(0), u32(7), u32(first)))),
      ],
    ],
  ])("leaves a file alone when %s", async (_, parts) => {
    const file = blob(...parts);
    expect(await fastStart(file)).toBe(file);
  });

  it("does not let a position outgrow its 32 bits", async () => {
    // Only the sizes matter here, so most of this file does not exist.
    const index = new Uint8Array(box("moov", track(stco(2 ** 32 - 20))));
    const head = new Uint8Array([
      ...ftyp,
      ...u32(1),
      ...ascii("mdat"),
      ...u64(2 ** 32),
    ]);
    const start = ftyp.length + 2 ** 32;
    const file = {
      size: start + index.length,
      type: "video/mp4",
      slice: (from: number, to: number) =>
        from >= start
          ? new Blob([index.slice(from - start, to - start)])
          : new Blob([head.slice(from, to)]),
    } as unknown as Blob;
    expect(await fastStart(file)).toBe(file);
  });
});
