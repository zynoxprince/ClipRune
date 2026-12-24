import { describe, expect, it } from "vitest";
import {
  describeMissing,
  inNewFile,
  isFileWithAll,
  nameAdded,
  plainFileName,
  withoutAdded,
  withSeparateSound,
  type AddedSound,
} from "../src/lib/added-sound";
import { createProject, type Project } from "../src/lib/types";
import { parseProjectBackup } from "../src/lib/project-backup";

const voiceOver = { bytes: 500 };
const separateSound = { bytes: 500 };
const mp4 = { type: "video/mp4", size: 900 };

describe("a file with sound that no other file has", () => {
  /** A project that gets one more sound, and what it is called then. */
  const named = (
    fileName: string,
    added: AddedSound,
    more?: keyof AddedSound,
  ) =>
    inNewFile(plainFileName({ fileName, ...added }), added, mp4, more).fileName;

  it("has a name of its own, however often something is added", () => {
    expect(named("Trip.mov", {}, "voiceOver")).toBe("Trip with voice-over.mp4");
    expect(named("Trip.mov", {}, "separateSound")).toBe(
      "Trip with separate sound.mp4",
    );
    const over = "Trip with voice-over.mp4";
    expect(named(over, { voiceOver }, "voiceOver")).toBe(over);
    const both = "Trip with separate sound and voice-over.mp4";
    expect(named(over, { voiceOver }, "separateSound")).toBe(both);
    expect(named(both, { voiceOver, separateSound }, "voiceOver")).toBe(both);
    // This one was called like that before anybody talked over it here.
    expect(named(over, {}, "voiceOver")).toBe(
      "Trip with voice-over with voice-over.mp4",
    );
    for (const more of ["voiceOver", "separateSound"] as const) {
      const long = named(`${"x".repeat(400)}.mov`, { voiceOver }, more);
      expect(long.length).toBeLessThanOrEqual(300);
      expect(long).toMatch(/voice-over\.mp4$/);
    }
  });

  it("still tells what it was called before", () => {
    const fileName = "Trip with voice-over.webm";
    expect(plainFileName({ fileName, voiceOver })).toBe("Trip.webm");
    expect(plainFileName({ fileName })).toBe(fileName);
  });

  it("is as long as the newest one of them", () => {
    expect(inNewFile("Trip.mov", { voiceOver }, mp4, "separateSound")).toEqual({
      fileName: "Trip with separate sound and voice-over.mp4",
      separateSound: { bytes: 900 },
      voiceOver: { bytes: 900 },
    });
    // Another order of videos adds nothing.
    expect(inNewFile("Trip.mov", {}, mp4)).toEqual({ fileName: "Trip.mov" });
    expect(inNewFile("Trip.mov", { separateSound }, mp4)).toEqual({
      fileName: "Trip with separate sound.mp4",
      separateSound: { bytes: 900 },
    });
  });

  it("is known again, and missed", () => {
    const both = { voiceOver, separateSound };
    for (const added of [{ voiceOver }, { separateSound }, both]) {
      expect(isFileWithAll(added, { size: 500 })).toBe(true);
      expect(isFileWithAll(added, { size: 501 })).toBe(false);
    }
    expect(isFileWithAll({}, { size: 500 })).toBe(false);
    expect(nameAdded({})).toBe("");
    expect(nameAdded(both)).toBe("your separate sound and your voice-over");
    expect(describeMissing({})).toBe("");
    expect(describeMissing({ separateSound })).toBe(
      "without your separate sound. Only the file that ClipRune made has it.",
    );
    expect(describeMissing(both)).toBe(
      "without your separate sound and your voice-over. Only the file that ClipRune made has them.",
    );
  });

  it("is forgotten with another one", () => {
    expect(Object.entries(withoutAdded({ separateSound }))).toEqual([
      ["separateSound", undefined],
    ]);
    expect(Object.keys(withoutAdded({}))).toEqual([]);
  });

  it("is remembered in backups", async () => {
    const project = createProject("Trip", 60, "Trip.mp4", 1920, 1080);
    const read = async (changes: object) =>
      parseProjectBackup(
        new Blob([JSON.stringify({ ...project, ...changes })]),
      );
    expect(await read({ separateSound })).toMatchObject({ separateSound });
    expect(await read({})).not.toHaveProperty("separateSound");
    await expect(read({ separateSound: { bytes: 0 } })).rejects.toThrow();
  });
});

describe("a project that gets the sound of a recorder", () => {
  const project: Project = {
    ...createProject("Trip", 60, "Trip with voice-over.mp4", 1920, 1080),
    updatedAt: 1,
    cues: [{ id: "one", start: 0, end: 2, text: "Hello there" }],
    clips: [{ id: "all", title: "All of it", start: 0, end: 60 }],
    waveform: { peaks: [0.2, 0.4], duration: 60 },
    voiceOver,
  };

  it("keeps everything but what was known about its sound", () => {
    const after = withSeparateSound(project, mp4);
    expect(after).toEqual({
      ...project,
      fileName: "Trip with separate sound and voice-over.mp4",
      separateSound: { bytes: 900 },
      voiceOver: { bytes: 900 },
      waveform: undefined,
      updatedAt: expect.any(Number),
    });
    expect(after.updatedAt).toBeGreaterThan(1);
    expect(after).not.toHaveProperty("parts");
  });

  it("may have somebody to hear now where nobody was", () => {
    const parts = [
      { name: "One", start: 0 },
      { name: "Two", start: 30, speechless: true as const },
    ];
    const after = withSeparateSound({ ...project, parts }, mp4);
    expect(after.parts?.map(({ speechless }) => speechless)).toEqual([
      undefined,
      undefined,
    ]);
    expect(after.parts).toEqual(
      parts.map(({ name, start }) => ({ name, start })),
    );
  });
});
