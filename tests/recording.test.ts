import { describe, expect, it } from "vitest";
import { parseProjectBackup } from "../src/lib/project-backup";
import { projectSchema } from "../src/lib/project-schema";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { recordedProject } from "../src/lib/recorded-project";
import {
  deviceProblem,
  microphoneRequest,
  cameraRequest,
  readingSeconds,
  recordingExtension,
  recordingName,
  recordingType,
  screenProblem,
  secondsThatFit,
  videoBitrate,
  wordsIn,
  type RecordingKind,
} from "../src/lib/recording";
import { sideBySide, sidePlace } from "../src/lib/side-by-side";

const KINDS: RecordingKind[] = ["camera", "screen", "both", "voice"];
const error = (name: string, message = "") => new DOMException(message, name);

describe("the file of a recording", () => {
  it("is one that this browser can write", () => {
    const only = (part: string) => (type: string) => type.includes(part);
    expect(recordingType("camera", () => true)).toMatch(/^video\/mp4/);
    expect(recordingType("voice", () => true)).toMatch(/^audio\/mp4/);
    // Windows can change their size, which only some codecs allow.
    expect(recordingType("screen", () => true)).toMatch(/vp9/);
    expect(recordingType("both", () => true)).toMatch(/vp9/);
    for (const kind of KINDS) {
      expect(recordingType(kind, only("webm"))).toMatch(/webm/);
      expect(recordingType(kind, () => false)).toBeUndefined();
    }
    expect(recordingType("screen", only("mp4"))).toMatch(/^video\/mp4/);
  });

  it("has an ending that other programs know", () => {
    expect(recordingExtension("video/mp4;codecs=avc1.64002A,mp4a.40.2")).toBe(
      "mp4",
    );
    expect(recordingExtension("audio/mp4;codecs=mp4a.40.2")).toBe("m4a");
    expect(recordingExtension("video/webm;codecs=vp9,opus")).toBe("webm");
    expect(recordingExtension("audio/webm;codecs=opus")).toBe("webm");
  });

  it("gets enough bits for its size, but not more than disks can write", () => {
    expect(videoBitrate(1920, 1080)).toBeGreaterThan(7_000_000);
    expect(videoBitrate(320, 240)).toBe(2_500_000);
    expect(videoBitrate(3840, 2160)).toBe(12_000_000);
    // A minute at 8 Mbit/s takes 60 MB, and three times that until it is used.
    expect(secondsThatFit(180_000_000, 8_000_000)).toBe(60);
    expect(secondsThatFit(-5, 8_000_000)).toBe(0);
  });
});

describe("the name of a recording", () => {
  const at = new Date(2026, 11, 22, 9, 5).getTime();
  it("is how the script begins, up to a good place to stop", () => {
    expect(recordingName(at, "  Hello there! Today we talk. ")).toBe(
      "Hello there!",
    );
    expect(recordingName(at, "Three things nobody told me\n\nFirst")).toBe(
      "Three things nobody told me",
    );
    expect(
      recordingName(
        at,
        "Most people think that you need a studio with a lot of lights to make a good video.",
      ),
    ).toBe("Most people think that you need a studio with a lot…");
    for (const name of [
      recordingName(at, "word ".repeat(400)),
      recordingName(at, "x".repeat(400)),
    ]) {
      expect(name.length).toBeLessThanOrEqual(61);
      expect(name.length).toBeGreaterThan(40);
    }
  });
  it("is the moment it was made if nobody has written anything", () => {
    expect(recordingName(at)).toBe("Recording, Dec 22, 09:05");
    expect(recordingName(at, " \n ")).toBe("Recording, Dec 22, 09:05");
    expect(recordingName(at, "…")).toBe("…");
  });
});

describe("reading aloud", () => {
  it("takes as long as the words and the speed say", () => {
    expect(wordsIn("")).toBe(0);
    expect(wordsIn("  One two\n\nthree ")).toBe(3);
    expect(readingSeconds("word ".repeat(140), 140)).toBe(60);
    expect(readingSeconds("", 140)).toBe(0);
  });
});

describe("asking for devices", () => {
  it("wants a certain one, or the side of a phone", () => {
    expect(cameraRequest("cam", "user")).toMatchObject({
      deviceId: { exact: "cam" },
    });
    expect(cameraRequest("cam", "user")).not.toHaveProperty("facingMode");
    expect(cameraRequest(undefined, "environment")).toMatchObject({
      facingMode: "environment",
    });
  });
  it("takes voices as they are, without the filters for calls", () => {
    expect(microphoneRequest(undefined, false)).toMatchObject({
      noiseSuppression: false,
      echoCancellation: false,
    });
    // Speakers play the shared video, which must not be heard twice.
    expect(microphoneRequest("mic", true)).toMatchObject({
      echoCancellation: true,
      deviceId: { exact: "mic" },
    });
  });

  it("explains what is wrong and what helps", () => {
    const told = (
      name: string,
      message?: string,
      kind: RecordingKind = "both",
    ) => deviceProblem(error(name, message), kind);
    expect(told("NotFoundError")).toMatch(/No camera with a microphone/);
    expect(told("NotFoundError", "", "voice")).toMatch(/^No microphone/);
    expect(told("NotAllowedError", "Permission denied")).toMatch(
      /may not use your camera and microphone yet/,
    );
    expect(told("NotAllowedError", "Permission denied by system")).toMatch(
      /^Your system settings/,
    );
    expect(told("NotReadableError", "", "voice")).toMatch(
      /^Your microphone could not be started/,
    );
    expect(deviceProblem("strange", "camera")).toMatch(/cannot record here/);
  });

  it("has nothing to explain to somebody who does not share a screen", () => {
    expect(screenProblem(error("NotAllowedError", "Permission denied"))).toBe(
      undefined,
    );
    expect(
      screenProblem(error("NotAllowedError", "Permission denied by system")),
    ).toMatch(/^Your system settings/);
    // It is not the camera that did not start.
    expect(
      screenProblem(error("NotReadableError", "Could not start video source")),
    ).toMatch(/^This screen could not be recorded/);
    expect(screenProblem(error("NotSupportedError"))).toMatch(/on a computer/);
  });
});

describe("a screen with a camera next to it", () => {
  it("keeps the shape of the screen", () => {
    expect(sideBySide({ width: 1920, height: 1080 })).toEqual({
      width: 2500,
      height: 900,
      screen: 1600,
    });
    expect(sideBySide({ width: 1440, height: 900 }).screen).toBe(1440);
    for (const [width, height] of [
      [1512, 982],
      [3440, 1440],
      [800, 1200],
      [100, 3000],
      [9000, 100],
    ]) {
      const { screen, ...all } = sideBySide({ width, height });
      expect(all.width - screen).toBe(all.height);
      // Encoders want even numbers, and the border between two blocks.
      expect(all.width % 2).toBe(0);
      expect(screen % 16).toBe(0);
      const shape = Math.max(0.5, Math.min(2.4, width / height));
      expect(screen / all.height).toBeCloseTo(shape, 1);
    }
  });

  it("puts each picture on its own side", () => {
    const layout = sideBySide({ width: 1512, height: 982 });
    const screen = sidePlace("screen", { width: 1512, height: 982 }, layout);
    // Nothing is left black for a pixel or two of difference.
    expect(screen).toMatchObject({ dx: 0, dy: 0, dw: layout.screen, dh: 900 });
    expect(screen.sw * screen.sh).toBeGreaterThan(1512 * 982 * 0.98);
    const camera = sidePlace("camera", { width: 1920, height: 1080 }, layout);
    expect(camera).toMatchObject({ dx: layout.screen, dw: 900, dh: 900 });
    expect(camera).toMatchObject({ sx: 420, sw: 1080, sh: 1080 });
  });

  it("shows all of a window that changes its shape meanwhile", () => {
    const layout = sideBySide({ width: 1920, height: 1080 });
    const place = sidePlace("screen", { width: 1000, height: 1000 }, layout);
    expect(place).toMatchObject({ sx: 0, sy: 0, sw: 1000, sh: 1000 });
    expect(place).toMatchObject({ dx: 350, dy: 0, dw: 900, dh: 900 });
    expect([place.left, place.wide]).toEqual([0, 1600]);
  });
});

describe("the project of a recording", () => {
  const made = (
    kind: RecordingKind,
    source: Partial<Parameters<typeof recordedProject>[0]> = {},
    cameraAt?: number,
    script?: string,
  ) =>
    recordedProject(
      { duration: 90, width: 1920, height: 1080, ...source },
      { kind, name: "Hello", cameraAt, script, file: { name: "Hello.webm" } },
    );

  it("has all of it as a clip, unless that is too long for an export", () => {
    expect(made("camera").clips).toMatchObject([
      { title: "Hello", start: 0, end: 90 },
    ]);
    expect(made("camera", { duration: 1_801 }).clips).toEqual([]);
  });

  it("cuts nothing off by accident", () => {
    expect(made("camera").frameMode).toBeUndefined();
    expect(made("screen")).toMatchObject({
      screenOnly: true,
      frameMode: "fit",
      frameBackground: "blur",
    });
    for (const project of [made("camera"), made("both", {}, 0.64)])
      expect(project).not.toHaveProperty("screenOnly");
    expect(made("voice", { audioOnly: true })).toMatchObject({
      frameMode: "card",
      audioOnly: true,
    });
    expect(made("both", { width: 2500, height: 900 }, 0.64)).toMatchObject({
      cameraAt: 0.64,
      frameMode: "split",
      splitShape: 1.7778,
    });
    // Without knowing where the camera is, it is a video like any other.
    expect(made("both").frameMode).toBeUndefined();
  });

  it("knows what was read, which is how its captions are written", async () => {
    const script = "Nobody tells you this!\n\nThe crème is 🥐.";
    const project = made("camera", {}, undefined, script);
    expect(project.script).toBe(script);
    const file = new File([JSON.stringify(project)], "Hello.cliprune.json");
    expect((await parseProjectBackup(file)).script).toBe(script);
    expect("script" in made("camera")).toBe(false);
    expect("script" in made("camera", {}, undefined, "")).toBe(false);

    const longest = PROJECT_LIMITS.scriptCharacters;
    const book = made("voice", {}, undefined, "word ".repeat(longest));
    expect(book.script).toHaveLength(longest);
    expect(projectSchema.safeParse(book).success).toBe(true);
    for (const script of [`${book.script}.`, 7, null])
      expect(projectSchema.safeParse({ ...book, script }).success).toBe(false);
  });

  it("survives being saved as a file", async () => {
    const screen = made("screen");
    expect(projectSchema.safeParse(screen).data).toEqual(screen);
    const project = made("both", { width: 2340, height: 900 }, 1440 / 2340);
    expect(projectSchema.safeParse(project).success).toBe(true);
    const file = new File([JSON.stringify(project)], "Hello.cliprune.json");
    expect((await parseProjectBackup(file)).cameraAt).toBe(project.cameraAt);
    for (const cameraAt of [0, 1, -1, 7, "0.5"])
      expect(projectSchema.safeParse({ ...project, cameraAt }).success).toBe(
        false,
      );
  });
});
