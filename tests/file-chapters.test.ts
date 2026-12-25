import { describe, expect, it, vi } from "vitest";
import {
  chaptersAmong,
  chaptersInFile,
  withChapters,
} from "../src/lib/file-chapters";
import * as mp3 from "../src/lib/mp3-chapters";
import { ascii, joined, makeBox, u32 } from "../src/lib/mp4-boxes";

const marks = [
  { time: 0, title: "Intro" },
  { time: 25.38, title: "Pricing" },
  { time: 66.541, title: "Goodbye" },
];
/** The least that an MP3 can be. */
const plain = new Blob([new Uint8Array([0xff, 0xfb, 0x94, 0xc4])]);
const listed = (first: string, ...rows: [seconds: number, title: string][]) =>
  new Blob([
    makeBox(first, ascii("isom")),
    makeBox(
      "moov",
      makeBox(
        "udta",
        makeBox(
          "chpl",
          u32(0),
          [rows.length],
          ...rows.map(([seconds, title]) =>
            joined(u32(0, seconds * 1e7), [title.length], ascii(title)),
          ),
        ),
      ),
    ),
  ]);

/** The same file behind as many bytes as somebody likes. */
const behind = (size: number, file: Blob) =>
  new Blob([makeBox("free", new Uint8Array(size - 8)), file]);

describe("chapters that a file brings along", () => {
  it("are found by what is in it, not by its name", async () => {
    const tagged = await withChapters(plain, "mp3", marks, 90);
    expect(await chaptersInFile(tagged, 90)).toEqual(marks);
    const movie = (first: string) => listed(first, [0, "A"], [20, "B"]);
    for (const file of [
      movie("ftyp"),
      movie("wide"),
      movie("free"),
      // Sizes that are line breaks if somebody reads them as letters.
      behind(10, movie("ftyp")),
      behind(13, movie("ftyp")),
    ])
      expect(await chaptersInFile(file, 90)).toEqual([
        { time: 0, title: "A" },
        { time: 20, title: "B" },
      ]);
  });

  it("are those that a recording of this length can have", async () => {
    const file = listed(
      "ftyp",
      [40, "Late"],
      [12, " One\t more "],
      [12, "Again"],
      [99, "Never"],
    );
    expect(await chaptersInFile(file, 90)).toEqual([
      // Nobody would find what is before the first one.
      { time: 0, title: "Intro" },
      { time: 12, title: "One more" },
      { time: 40, title: "Late" },
    ]);
  });

  it("are none if there is only one", async () => {
    expect(await chaptersInFile(listed("ftyp", [0, "All of it"]), 90)).toEqual(
      [],
    );
  });

  it("can also be known from somewhere else", () => {
    expect(chaptersAmong(marks, 90)).toEqual(marks);
    // What comes after its end, nobody ever reaches.
    expect(chaptersAmong(marks, 50)).toEqual(marks.slice(0, 2));
    expect(chaptersAmong(marks, 20)).toEqual([]);
    expect(chaptersAmong([], 90)).toEqual([]);
  });

  it("never keep anybody from a recording", async () => {
    const broken = new Blob([listed("ftyp", [0, "A"], [20, "B"]).slice(0, 60)]);
    for (const file of [
      broken,
      new Blob([]),
      new Blob(["ID3"]),
      new Blob(["RIFF1234WAVEfmt "]),
      new Blob([joined(ascii("ID3"), [3, 0, 0, 0, 0, 1, 0], ascii("CHAP"))]),
      new Blob([joined(u32(4), ascii("ftyp"), u32(1, 2, 3))]),
    ])
      expect(await chaptersInFile(file, 90)).toEqual([]);
  });
});

describe("chapters in a new file", () => {
  it("are left out where there is only one, or a file has none", async () => {
    expect(await withChapters(plain, "mp3", marks.slice(0, 1), 90)).toBe(plain);
    const read = vi.spyOn(plain, "slice");
    expect(await withChapters(plain, "wav", marks, 90)).toBe(plain);
    // It can be huge.
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it("are not worth the sound that somebody has waited for", async () => {
    const spy = vi.spyOn(mp3, "withMp3Chapters");
    const unreadable = new Blob(["sound"]);
    vi.spyOn(unreadable, "slice").mockImplementation(() => {
      throw new Error("No room");
    });
    expect(await withChapters(unreadable, "mp3", marks, 90)).toBe(unreadable);
    // Not even a movie, whatever its name says.
    expect(await withChapters(plain, "m4a", marks, 90)).toBe(plain);
    spy.mockRestore();
  });
});
