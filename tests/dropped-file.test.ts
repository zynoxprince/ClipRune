import { describe, expect, it } from "vitest";
import {
  fileKind,
  mayBeHeard,
  RECORDED_FILES,
  SOUND_FILES,
  soundsApart,
  VIDEO_FILES,
} from "../src/lib/dropped-file";

describe("files dropped on the window", () => {
  it("recognizes videos, captions and project backups by name", () => {
    expect(fileKind({ name: "Talk.MP4", type: "" })).toBe("video");
    expect(fileKind({ name: "talk.en.vtt", type: "" })).toBe("captions");
    expect(fileKind({ name: "show.cliprune.json", type: "" })).toBe("project");
  });
  it("recognizes music", () => {
    expect(fileKind({ name: "Theme.MP3", type: "" })).toBe("music");
    expect(fileKind({ name: "theme.m4a", type: "audio/mp4" })).toBe("music");
    expect(fileKind({ name: "theme", type: "audio/x-wav" })).toBe("music");
  });
  it("recognizes pictures", () => {
    expect(fileKind({ name: "Beach.JPG", type: "" })).toBe("picture");
    expect(fileKind({ name: "logo.svg", type: "image/svg+xml" })).toBe(
      "picture",
    );
    expect(fileKind({ name: "Pasted", type: "image/png" })).toBe("picture");
  });
  it("falls back to the type for unusual video names", () => {
    expect(fileKind({ name: "capture", type: "video/mp4" })).toBe("video");
    expect(fileKind({ name: "clip.new", type: "video/x-new" })).toBe("video");
  });
  it("knows what browsers cannot play, as it can be converted", () => {
    for (const name of ["Holiday.AVI", "00012.MTS", "dvd.vob", "phone.3gp"])
      expect(fileKind({ name, type: "" })).toBe("video");
    // Types are only guessed by the system, and some guess wrong.
    expect(fileKind({ name: "talk.wmv", type: "audio/x-ms-wma" })).toBe(
      "video",
    );
    for (const name of ["Memo.caf", "Theme.aiff", "call.AMR", "old.wma"])
      expect(fileKind({ name, type: "" })).toBe("music");
  });
  it("knows everything that a file picker offers", () => {
    const named = (list: string) =>
      list.split(",").filter((entry) => entry.startsWith("."));
    expect(named(VIDEO_FILES)).toContain(".mkv");
    expect(named(SOUND_FILES)).toContain(".m4b");
    for (const extension of named(VIDEO_FILES))
      expect(fileKind({ name: `a${extension}`, type: "" })).toBe("video");
    for (const extension of named(SOUND_FILES))
      expect(fileKind({ name: `a${extension}`, type: "" })).toBe("music");
  });
  it("knows what there may be a sound in", () => {
    const heard = RECORDED_FILES.split(",").filter((entry) =>
      entry.startsWith("."),
    );
    for (const name of [".wav", ".mp4", ".aif", ".mts"])
      expect(heard).toContain(name);
    for (const extension of heard)
      expect(mayBeHeard({ name: `ZOOM0001${extension}`, type: "" })).toBe(true);
    expect(mayBeHeard({ name: "Interview.CAF", type: "" })).toBe(true);
    expect(mayBeHeard({ name: "recording", type: "audio/amr" })).toBe(true);
    expect(mayBeHeard({ name: "notes.txt", type: "text/plain" })).toBe(false);
    expect(mayBeHeard({ name: "beach.jpg", type: "image/jpeg" })).toBe(false);
    expect(mayBeHeard({ name: "", type: "" })).toBe(false);
  });
  it("takes sounds next to a video for what a recorder heard", () => {
    const files = ["ZOOM0003.WAV", "C0001.MP4", "Lav.aiff", "notes.txt"].map(
      (name) => ({ name, type: "" }),
    );
    const [zoom, video, lav, notes] = files;
    expect(soundsApart(files)).toEqual({
      sounds: [zoom, lav],
      rest: [video, notes],
    });
    // On their own, they are what somebody wants to work with.
    expect(soundsApart([zoom, lav])).toEqual({ sounds: [], rest: [zoom, lav] });
    expect(soundsApart([zoom, lav], true).sounds).toEqual([zoom, lav]);
    // Two cameras are two videos, whatever they write.
    const cameras = [video, { name: "00012.MTS", type: "" }];
    expect(soundsApart(cameras)).toEqual({ sounds: [], rest: cameras });
    // A project of sounds has no use for the video.
    expect(soundsApart([zoom, video], false).rest).toEqual([zoom, video]);
    expect(soundsApart([])).toEqual({ sounds: [], rest: [] });
  });
  it("leaves everything else alone", () => {
    expect(fileKind({ name: "notes.pdf", type: "application/pdf" })).toBe(
      "other",
    );
    expect(fileKind({ name: "constructor", type: "" })).toBe("other");
    expect(fileKind({ name: "", type: "" })).toBe("other");
  });
});
