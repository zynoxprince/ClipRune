import { describe, expect, it } from "vitest";
import {
  canKeepSound,
  colorsOf,
  copying,
  decoding,
  encoding,
  recording,
  sidesOf,
  type Film,
} from "../src/lib/convert-commands";
import type { PictureFacts } from "../src/lib/source-facts";

const picture: PictureFacts = {
  track: 0,
  codec: "h264",
  pixels: "yuv420p",
  width: 1920,
  height: 1080,
  rate: { pictures: 30_000, seconds: 1001 },
  colors: { primaries: "bt709", transfer: "bt709", matrix: "bt709" },
};
const sound = { track: 2, codec: "ac3", channels: 6 };
const film: Film = { picture, sound, duration: 12, chapters: [] };

/** What comes behind an argument, as often as it is there. */
const after = (args: string[], name: string) =>
  args.flatMap((arg, at) => (arg === name ? [args[at + 1]] : []));
const input = ["-i", "/source/input"];
const evened = "aresample=48000:async=1:first_pts=0";
const asAac = ["-c:a", "aac", "-b:a", "256000"];

describe("leaving pictures as they are", () => {
  it("only takes another sound", () => {
    expect(copying(film, false)).toEqual({
      args: [
        ...["-fflags", "+genpts", ...input, "-map", "0:0", "-c:v", "copy"],
        ...["-map", "0:2", "-af", evened, "-ac", "2", ...asAac],
        ...["-map_chapters", "-1", "-f", "mp4", "/output"],
      ],
      type: "video/mp4",
    });
  });

  it("leaves a sound alone that everybody knows", () => {
    const { args } = copying(film, true);
    expect(args).toEqual([
      ...["-fflags", "+genpts", ...input, "-map", "0:0", "-c:v", "copy"],
      ...["-map", "0:2", "-c:a", "copy"],
      ...["-map_chapters", "-1", "-f", "mp4", "/output"],
    ]);
  });

  it("needs no sound", () => {
    for (const keepsSound of [true, false]) {
      const { args } = copying({ ...film, sound: undefined }, keepsSound);
      expect(after(args, "-map")).toEqual(["0:0"]);
      expect(args).not.toContain("-c:a");
    }
  });

  it("gives them the name under which Safari knows them", () => {
    const hevc = { ...film, picture: { ...picture, codec: "hevc" } };
    const { args } = copying(hevc, false);
    expect(after(args, "-tag:v")).toEqual(["hvc1"]);
    expect(after(args, "-f")).toEqual(["mp4"]);
  });

  it.each(["vp8", "vp9"])(
    "keeps %s in the kind of file it is from",
    (codec) => {
      // AAC cannot be in there, and the Opus of this converter crashes.
      const web = { ...film, picture: { ...picture, codec } };
      const { args, type } = copying(web, false);
      expect(type).toBe("video/webm");
      expect(after(args, "-f")).toEqual(["webm"]);
      expect(after(args, "-c:a")).toEqual(["libvorbis"]);
      expect(after(args, "-b:a")).toEqual(["256000"]);
    },
  );
});

describe("a sound that goes along with the pictures", () => {
  it("is one that can be in the same kind of file", () => {
    const keeps = (heard: string | undefined, seen = "h264") =>
      canKeepSound({
        ...film,
        picture: { ...picture, codec: seen },
        sound: heard === undefined ? undefined : { ...sound, codec: heard },
      });
    expect(["h264", "hevc", "av1"].map((seen) => keeps("aac", seen))).toEqual([
      ...[true, true, true],
    ]);
    expect(["vp8", "vp9"].map((seen) => keeps("aac", seen))).toEqual([
      ...[false, false],
    ]);
    expect(["ac3", "mp3", "", undefined].map((heard) => keeps(heard))).toEqual([
      ...[false, false, false, false],
    ]);
  });
});

describe("making pictures anew", () => {
  const shown = (changes: Partial<PictureFacts> = {}) =>
    after(decoding({ ...film, picture: { ...picture, ...changes } }), "-vf")[0];

  it("gives them to an encoder elsewhere, one after the other", () => {
    expect(decoding(film)).toEqual([
      ...[...input, "-map", "0:0", "-vf", shown()],
      ...["-fps_mode", "passthrough", "-f", "rawvideo", "/pictures"],
      ...["-map", "0:2", "-af", evened, "-ac", "2", "-f", "f32le", "/sound"],
    ]);
    const silent = decoding({ ...film, sound: undefined });
    expect(silent.at(-1)).toBe("/pictures");
    expect(silent).not.toContain("/sound");
  });

  it("makes whole pictures at steady times out of anything", () => {
    expect(shown()).toBe(
      [
        "bwdif=mode=send_frame:deint=interlaced",
        "fps=30000/1001:start_time=0",
        "scale=1920:1080:out_range=tv",
        "format=yuv420p",
        "setsar=1",
      ].join(","),
    );
  });

  it("only guesses colors that a file does not explain", () => {
    const scale = (changes: Partial<PictureFacts>) =>
      shown(changes).split(",")[2];
    const colors = { matrix: "gbr" };
    expect(scale({ colors })).toBe(
      "scale=1920:1080:out_range=tv:out_color_matrix=bt709",
    );
    expect(scale({ colors: {}, width: 640, height: 480 })).toBe(
      "scale=640:480:out_range=tv:out_color_matrix=bt601",
    );
    expect(scale({ colors: { matrix: "bt470bg" }, height: 576 })).toBe(
      "scale=1920:576:out_range=tv",
    );
    expect(scale({ colors: {}, height: 720 })).toContain("bt709");
    expect(scale({ colors: {}, height: 718 })).toContain("bt601");
  });

  it("can do all of it alone, with a complete picture every second", () => {
    expect(encoding(film)).toEqual({
      args: [
        ...[...input, "-map", "0:0", "-vf", shown()],
        ...["-c:v", "libx264", "-preset", "ultrafast", "-crf", "20"],
        ...["-force_key_frames", "expr:gte(t,n_forced)"],
        ...["-map", "0:2", "-af", evened, "-ac", "2", ...asAac],
        ...["-map_chapters", "-1", "-f", "mp4", "/output"],
      ],
      type: "video/mp4",
    });
    expect(encoding({ ...film, sound: undefined }).args).not.toContain("-c:a");
  });
});

describe("the colors of a picture", () => {
  it("are what the file says, in the words of browsers", () => {
    expect(
      colorsOf({
        ...picture,
        colors: {
          primaries: "bt2020",
          transfer: "arib-std-b67",
          matrix: "bt2020nc",
        },
      }),
    ).toEqual({
      primaries: "bt2020",
      transfer: "hlg",
      matrix: "bt2020-ncl",
      // They are made smaller than that while they are read.
      fullRange: false,
    });
  });

  it("are the usual ones of its time otherwise", () => {
    const usual = (height: number) =>
      colorsOf({ ...picture, height, colors: { matrix: "unknown" } });
    expect(usual(480)).toMatchObject({
      primaries: "smpte170m",
      transfer: "smpte170m",
      matrix: "smpte170m",
    });
    expect(usual(720)).toMatchObject({
      primaries: "bt709",
      transfer: "bt709",
      matrix: "bt709",
    });
  });
});

describe("a recording without a film", () => {
  it("becomes a small file with nothing but sound", () => {
    expect(recording(sound)).toEqual({
      args: [
        ...[...input, "-map", "0:2", "-af", evened, "-ac", "2", ...asAac],
        ...["-map_chapters", "-1", "-f", "mp4", "/output"],
      ],
      type: "audio/mp4",
    });
  });

  it("keeps its cover", () => {
    const { args } = recording(sound, 0);
    expect(after(args, "-map")).toEqual(["0:2", "0:0"]);
    expect(after(args, "-c:v")).toEqual(["copy"]);
    expect(after(args, "-disposition:v:0")).toEqual(["attached_pic"]);
  });

  it("stays one voice if it is only one", () => {
    expect(sidesOf({ ...sound, channels: 1 })).toBe(1);
    expect(sidesOf({ ...sound, channels: 2 })).toBe(2);
    expect(sidesOf(sound)).toBe(2);
    const { args } = recording({ ...sound, channels: 1 });
    expect(after(args, "-ac")).toEqual(["1"]);
  });
});
