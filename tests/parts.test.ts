import { describe, expect, it } from "vitest";
import {
  clipOfEach,
  edgeAt,
  filesIn,
  inOrder,
  joinedFileName,
  nameTogether,
  partNamed,
  partRanges,
  plainFileName,
  rangeAt,
  startsOf,
  talkedOverFileName,
  titleOf,
} from "../src/lib/parts";

/** Three videos in one source of twelve seconds. */
const parts = [
  { name: "Beach 1.mp4", start: 0 },
  { name: "IMG_0412.MOV", start: 4 },
  { name: "Sunset at the pier.mp4", start: 7.034 },
];
const source = { parts, duration: 12 };

describe("where the parts of a source are", () => {
  it("lets each begin where the one before is over, in whole milliseconds", () => {
    expect(startsOf([4, 3.0334, 4.966])).toEqual([0, 4, 7.034, 12]);
    // To a computer, this is a little more than 2007 ms. Nothing is added.
    expect(2.007 * 1000).toBeGreaterThan(2007);
    expect(startsOf([2.007, 1])).toEqual([0, 2.007, 3.007]);
    expect(startsOf([])).toEqual([0]);
  });

  it("ends a part before anything of the next one is seen", () => {
    expect(partRanges(source)).toEqual([
      { start: 0, end: 3.999 },
      { start: 4, end: 7.033 },
      { start: 7.034, end: 12 },
    ]);
  });

  it("knows a single file as one part", () => {
    const whole = [{ start: 0, end: 12 }];
    expect(partRanges({ duration: 12 })).toEqual(whole);
    expect(partRanges({ parts: [], duration: 12 })).toEqual(whole);
  });

  it("finds the part of a moment, also right where two of them meet", () => {
    const ranges = partRanges(source);
    const at = (time: number) => ranges.indexOf(rangeAt(ranges, time));
    expect([0, 3.9999, 4, 7.033, 7.034, 12, 99].map(at)).toEqual([
      0, 0, 1, 1, 2, 2, 2,
    ]);
    // Something that begins before the source belongs to its first part.
    expect(at(-1)).toBe(0);
  });

  it("moves an edge that is on a joint to its own side", () => {
    expect(edgeAt(source, "start", 4)).toBe(4);
    expect(edgeAt(source, "start", 3.999)).toBe(4);
    expect(edgeAt(source, "end", 4)).toBe(3.999);
    expect(edgeAt(source, "end", 4.001)).toBe(3.999);
    expect(edgeAt(source, "end", 7.034)).toBe(7.033);
  });

  it("leaves all other edges alone", () => {
    for (const edge of ["start", "end"] as const) {
      for (const time of [0, 0.001, 3.99, 4.01, 12])
        expect(edgeAt(source, edge, time)).toBe(time);
      expect(edgeAt({}, edge, 4)).toBe(4);
    }
  });
});

describe("what files are called", () => {
  it.each([
    ["Sunset at the pier.mp4", "Sunset at the pier"],
    ["Episode 12 - Käse & Wein.mkv", "Episode 12 - Käse & Wein"],
    ["my_first_vlog.mov", "my first vlog"],
    ["v2.final.mp4", undefined],
    ["Interview.with.Ada.mp4", "Interview.with.Ada"],
    ["東京の朝.mp4", "東京の朝"],
    ["Día 3.mp4", "Día 3"],
  ])("takes %s as a title if a person wrote it", (name, title) => {
    expect(titleOf(name)).toBe(title);
  });

  it.each([
    "IMG_0412.MOV",
    "VID_20261220_101542.mp4",
    "PXL_20261220_101542123.mp4",
    "20261220_101542.mp4",
    "DSC_0001.MP4",
    "DSCF2210.MOV",
    "GX010123.MP4",
    "GOPR0123.MP4",
    "DJI_0042_D.MP4",
    "MVI_1234.MOV",
    "C0001.MP4",
    "00012.MTS",
    "RPReplay_Final1766220000.MP4",
    "WhatsApp Video 2026-12-20 at 10.15.42.mp4",
    "Screen Recording 2026-12-20 at 10.15.42.mov",
    "trim.8A1F2B3C-4D5E-6F70-8192-A3B4C5D6E7F8.MOV",
    "8a1f2b3c4d5e6f708192a3b4c5d6e7f8.mp4",
    "5F0C1AB2-DEAD-4BEE-9FAC-0123CAFE4567.MOV",
    "Screencast from 2026-12-20 10-15-42.webm",
    "Voice Memo 3.m4a",
    "Untitled.mp4",
    "clip (1).mp4",
  ])("does not call anything “%s”", (name) => {
    expect(titleOf(name)).toBeUndefined();
  });

  it("puts them into the order that people expect", () => {
    const sorted = (...names: string[]) =>
      inOrder(names.map((name) => ({ name }))).map(({ name }) => name);
    expect(sorted("Day 10.mp4", "Day 2.mp4", "day 1.mp4")).toEqual([
      "day 1.mp4",
      "Day 2.mp4",
      "Day 10.mp4",
    ]);
    // These cameras count the files of a recording before its number.
    expect(
      sorted("GX020123.MP4", "GX010124.MP4", "GX010123.MP4", "GX030123.MP4"),
    ).toEqual(["GX010123.MP4", "GX020123.MP4", "GX030123.MP4", "GX010124.MP4"]);
    expect(sorted("GP010123.MP4", "GOPR0124.MP4", "GOPR0123.MP4")).toEqual([
      "GOPR0123.MP4",
      "GP010123.MP4",
      "GOPR0124.MP4",
    ]);
  });

  it("does not change the list that it gets", () => {
    const files = [{ name: "b" }, { name: "a" }];
    inOrder(files);
    expect(files.map(({ name }) => name)).toEqual(["b", "a"]);
  });

  it.each([
    [["Baking day 1.mp4", "Baking day 2.mp4"], "Baking day"],
    [["Holiday (1).mp4", "Holiday (2).mp4"], "Holiday"],
    [["Holiday.mp4", "Holiday 2.mp4"], "Holiday"],
    [["What now? 1.mp4", "What now? 2.mp4"], "What now?"],
    // Half of a word is not what they have in common.
    [["Beach.mp4", "Bears.mp4"], "Beach and 1 more"],
    [["Our beach.mp4", "Our bears.mp4"], "Our"],
    [["Sunset.mp4", "Beach.mp4", "Party.mp4"], "Sunset and 2 more"],
    [["IMG_0412.MOV", "IMG_0413.MOV"], "IMG_0412 and 1 more"],
  ])("finds one name for %j", (names, together) => {
    expect(nameTogether(names)).toBe(together);
  });
});

describe("a file with captions", () => {
  const trip = ["Trip 1.mp4", "Trip 2.mp4", "Trip 2.final.mov", ".mp4"].map(
    (name) => ({ name }),
  );
  it.each([
    ["Trip 1.srt", 0],
    ["trip 2.VTT", 1],
    ["Trip 2.mp4.srt", 1],
    ["Trip 2.en.srt", 1],
    ["Trip 2.final.srt", 2],
    ["Trip 2.final.de.vtt", 2],
    // Nobody knows for certain what these are for.
    ["Trip.srt", undefined],
    ["Trip 12.srt", undefined],
    ["captions.srt", undefined],
    [".srt", undefined],
  ])("called %s is for the video of that name", (name, part) => {
    expect(partNamed(trip, name)).toBe(part);
  });

  it("is for none if several have the same name", () => {
    const same = [{ name: "a.mp4" }, { name: "A.mov" }, { name: "b.mp4" }];
    expect(partNamed(same, "a.srt")).toBeUndefined();
    expect(partNamed(same, "b.srt")).toBe(2);
    expect(partNamed([], "a.srt")).toBeUndefined();
  });

  it("can write the same letters in another way", () => {
    const [name] = ["Día 3.mp4".normalize("NFC")];
    expect(partNamed([{ name }], "Día 3.srt".normalize("NFD"))).toBe(0);
  });
});

describe("the file that several videos become", () => {
  it("is named after them, with the ending of what it is", () => {
    expect(joinedFileName("Trip", { type: "video/mp4" })).toBe("Trip.mp4");
    expect(joinedFileName("Trip", { type: "video/webm" })).toBe("Trip.webm");
    expect(joinedFileName("Talk", { type: "audio/webm" })).toBe("Talk.webm");
    expect(joinedFileName("Talk", { type: "audio/mp4" })).toBe("Talk.mp4");
  });
});

describe("the file that also has a voice in it", () => {
  const named = (fileName: string, voiceOver?: { bytes: number }) =>
    talkedOverFileName(plainFileName({ fileName, voiceOver }), {
      type: "video/mp4",
    });
  it("has a name of its own, however often somebody talks over it", () => {
    expect(named("Trip.mov")).toBe("Trip with voice-over.mp4");
    expect(named("Trip with voice-over.mp4", { bytes: 1 })).toBe(
      "Trip with voice-over.mp4",
    );
    // This one was called like that before anybody talked over it here.
    expect(named("Trip with voice-over.mp4")).toBe(
      "Trip with voice-over with voice-over.mp4",
    );
    expect(named("x".repeat(400)).length).toBeLessThanOrEqual(300);
  });
  it("still tells what it was called before", () => {
    const voiceOver = { bytes: 1 };
    const fileName = "Trip with voice-over.webm";
    expect(plainFileName({ fileName, voiceOver })).toBe("Trip.webm");
    expect(plainFileName({ fileName })).toBe(fileName);
  });
});

describe("a clip of each part", () => {
  const facts = ({ start, end, title }: ReturnType<typeof clipOfEach>[0]) => ({
    start,
    end,
    title,
  });

  it("is called like its file, or has a number", () => {
    const clips = clipOfEach(source);
    expect(clips.map(facts)).toEqual([
      { start: 0, end: 3.999, title: "Beach 1" },
      { start: 4, end: 7.033, title: "Clip 2" },
      { start: 7.034, end: 12, title: "Sunset at the pier" },
    ]);
    expect(new Set(clips.map(({ id }) => id)).size).toBe(3);
  });

  it("is called what a file says about itself", () => {
    const titles = ["The first episode", undefined, "The third one"];
    expect(clipOfEach(source, titles).map(({ title }) => title)).toEqual([
      "The first episode",
      "Clip 2",
      "The third one",
    ]);
  });

  it("is only there where it can be exported", () => {
    const parts = [
      { name: "IMG_1.MOV", start: 0 },
      { name: "A long talk.mp4", start: 60 },
      { name: "IMG_3.MOV", start: 1860.001 },
    ];
    // The one in the middle is a moment longer than half an hour.
    expect(clipOfEach({ parts, duration: 1900 }).map(facts)).toEqual([
      { start: 0, end: 59.999, title: "Clip 1" },
      { start: 60, end: 1860, title: "A long talk" },
      { start: 1860.001, end: 1900, title: "Clip 3" },
    ]);
    const longer = parts.with(2, { name: "IMG_3.MOV", start: 1861 });
    expect(
      clipOfEach({ parts: longer, duration: 1900 }).map(({ title }) => title),
    ).toEqual(["Clip 1", "Clip 3"]);
  });
});

describe("the files on the timeline", () => {
  it("are there with their names", () => {
    expect(filesIn({ ...source, clips: [] })).toEqual([
      { start: 0, end: 3.999, name: "Beach 1" },
      { start: 4, end: 7.033, name: "IMG_0412" },
      { start: 7.034, end: 12, name: "Sunset at the pier" },
    ]);
  });

  it("do not say again what a clip in them is called", () => {
    const [first, second, third] = clipOfEach(source);
    const named = (clips: ReturnType<typeof clipOfEach>) =>
      filesIn({ ...source, clips }).map(({ name }) => name);
    expect(named([first, second, third])).toEqual([
      undefined,
      "IMG_0412",
      undefined,
    ]);
    expect(named([{ ...first, title: "At the sea" }])[0]).toBe("Beach 1");
    // Somewhere else, the same name says nothing about this file.
    expect(named([{ ...first, start: 5, end: 6 }])[0]).toBe("Beach 1");
  });

  it("are no news in a project of a single file", () => {
    expect(filesIn({ duration: 12, clips: [] })).toEqual([]);
  });
});
