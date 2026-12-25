import { describe, expect, it } from "vitest";
import {
  ascii,
  boxAt,
  boxesIn,
  boxesOf,
  isFragmented,
  joined,
  makeBox,
  movieOf,
  nameAt,
  u16,
  u32,
} from "../src/lib/mp4-boxes";

const names = (boxes: readonly { type: string }[]) =>
  boxes.map(({ type }) => type);
const viewOf = (bytes: Uint8Array<ArrayBuffer>) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.length);

describe("the boxes of an MP4", () => {
  it("are found by their sizes, however these are written", async () => {
    const file = joined(
      makeBox("ftyp", ascii("isom")),
      // One that needs more than 32 bits, or could have.
      joined(u32(1), ascii("free"), u32(0, 20), [1, 2, 3, 4]),
      // The last one can go on until the end, as in a stream.
      joined(u32(0), ascii("mdat"), new Uint8Array(30)),
    );
    const boxes = await boxesOf(new Blob([file]));
    expect(boxes).toEqual([
      { type: "ftyp", start: 0, body: 8, end: 12 },
      { type: "free", start: 12, body: 28, end: 32 },
      { type: "mdat", start: 32, body: 40, end: 70 },
    ]);
    expect(await boxesOf(new Blob([]))).toEqual([]);
  });

  it("are refused if they cannot be true", async () => {
    const box = makeBox("moov", new Uint8Array(20));
    // The end is missing.
    await expect(boxesOf(new Blob([box.slice(0, 20)]))).rejects.toThrow();
    // One cannot be smaller than its own head, whatever comes behind it.
    const small = joined(u32(4, 0), ascii("moov"), new Uint8Array(20));
    await expect(boxesOf(new Blob([small]))).rejects.toThrow("not whole");
    // Nor can one go on behind the end, however much is in front of it.
    const large = joined(u32(30), ascii("mdat"), new Uint8Array(10));
    await expect(boxesOf(new Blob([box, large]))).rejects.toThrow("not whole");
  });

  it("are found inside of each other, by their names", () => {
    const inner = makeBox("chap", u32(7));
    const bytes = joined(
      makeBox("mdia"),
      makeBox("tref", makeBox("hint", u32(3)), inner),
      // QuickTime ends some lists like this.
      u32(0),
    );
    const view = viewOf(bytes);
    const all = { type: "trak", start: 0, body: 0, end: bytes.length };
    expect(names(boxesIn(view, all))).toEqual(["mdia", "tref"]);
    const found = boxAt(view, all, "tref", "chap")!;
    expect(view.getUint32(found.body)).toBe(7);
    expect(boxAt(view, all, "tref", "none")).toBeUndefined();
    expect(boxAt(view, all, "none", "chap")).toBeUndefined();
    expect(boxAt(view, undefined, "tref")).toBeUndefined();
  });

  it("tell whether a movie was written bit by bit", async () => {
    const start = makeBox("ftyp", ascii("isom"));
    const media = makeBox("mdat", new Uint8Array(30));
    const header = makeBox("mvhd", new Uint8Array(100));
    const whole = makeBox("moov", header, makeBox("trak"));
    const pieces = makeBox("moov", header, makeBox("trak"), makeBox("mvex"));
    const ask = (...boxes: Uint8Array<ArrayBuffer>[]) =>
      isFragmented(new Blob(boxes));
    expect(await ask(start, pieces, makeBox("moof"), media)).toBe(true);
    expect(await ask(start, whole, media)).toBe(false);
    expect(await ask(start, media, whole)).toBe(false);
    // Another box can have that name, too.
    expect(await ask(start, makeBox("mvex"), whole)).toBe(false);
    expect(await ask(start, whole, makeBox("mvex"))).toBe(false);
    expect(await ask(start, media)).toBe(false);
    // Nothing behind its index has to be there for that.
    expect(await ask(start, pieces, media.slice(0, 9))).toBe(true);
    // QuickTime ends its lists with nothing.
    const older = makeBox("moov", header, makeBox("trak"), u32(0));
    expect(await ask(start, media, older)).toBe(false);
  });

  it("have one that tells about all others", async () => {
    const [start, media] = [makeBox("ftyp"), makeBox("mdat", [1, 2, 3])];
    const movie = makeBox("moov", makeBox("mvhd", u32(5)), makeBox("trak"));
    for (const boxes of [
      [start, movie, media],
      [start, media, movie],
      // Whatever is wrong with what comes behind it.
      [movie, media.slice(0, 9)],
    ]) {
      const { view, movie: found } = (await movieOf(new Blob(boxes)))!;
      expect(view.byteLength).toBe(movie.length);
      expect(names(boxesIn(view, found))).toEqual(["mvhd", "trak"]);
      const header = boxAt(view, found, "mvhd")!;
      expect(view.getUint32(header.body)).toBe(5);
      expect(nameAt(view, header.start + 4)).toBe("mvhd");
    }
    expect(await movieOf(new Blob([start, media]))).toBeUndefined();
    expect(await movieOf(new Blob([]))).toBeUndefined();
    // Nobody wants to have more than that in memory.
    const huge = [u32(1), ascii("moov"), u32(0, 2 ** 26 + 1)].map((numbers) =>
      Uint8Array.from(numbers),
    );
    const zeros = new Blob([new Uint8Array(2 ** 26 + 1 - 16)]);
    expect(await movieOf(new Blob([...huge, zeros]))).toBeUndefined();
  });

  it("have numbers with the largest part first", () => {
    expect(u16(1, 0xfffe)).toEqual([0, 1, 255, 254]);
    expect(u32(0x01020304, 2 ** 32 - 1)).toEqual([
      ...[1, 2, 3, 4],
      ...[255, 255, 255, 255],
    ]);
    expect([...makeBox("abcd", [9], u16(1))]).toEqual([
      ...[0, 0, 0, 11, 97, 98, 99, 100, 9, 0, 1],
    ]);
  });
});
