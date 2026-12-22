import { describe, expect, it } from "vitest";
import { fileKind } from "../src/lib/dropped-file";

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
  it("falls back to the type for unusual video names", () => {
    expect(fileKind({ name: "capture", type: "video/mp4" })).toBe("video");
    expect(fileKind({ name: "clip.3gp", type: "video/3gpp" })).toBe("video");
  });
  it("leaves everything else alone", () => {
    expect(fileKind({ name: "photo.png", type: "image/png" })).toBe("other");
    expect(fileKind({ name: "constructor", type: "" })).toBe("other");
    expect(fileKind({ name: "", type: "" })).toBe("other");
  });
});
