import { describe, expect, it } from "vitest";
import {
  BATCH_ARCHIVE_MAX_BYTES,
  CAPTURE_MAX_OUTPUT_BYTES,
  SOUND_MAX_OUTPUT_BYTES,
} from "../src/lib/export-budget";
import {
  AUDIO_BITRATE,
  fitsOneClip,
  isExportFormat,
  isSoundFormat,
  largestBytes,
  maxExportSeconds,
  recordingBitrate,
  soundBitrate,
  soundBytes,
  videoBitrate,
} from "../src/lib/export-settings";
import { WEBCODECS_MAX_OUTPUT_BYTES } from "../src/lib/export-webcodecs";
import { fileSize } from "../src/lib/file-size";

describe("how long a video can get", () => {
  it.each([720, 1080] as const)(
    "never offers a length at %ip that a size limit would stop later",
    (resolution) => {
      const largest = largestBytes(maxExportSeconds(resolution), resolution);
      // Encoders only aim for a bit rate, so they need some room to miss it.
      expect(largest * 1.25).toBeLessThan(WEBCODECS_MAX_OUTPUT_BYTES);
      expect(largest * 1.25).toBeLessThan(BATCH_ARCHIVE_MAX_BYTES);
    },
  );

  it.each([720, 1080] as const)(
    "fits the longest recording at %ip into memory",
    (resolution) => {
      const seconds = maxExportSeconds(resolution, "capture");
      expect(seconds).toBeLessThan(maxExportSeconds(resolution));
      const bitrate = recordingBitrate(
        resolution,
        seconds,
        CAPTURE_MAX_OUTPUT_BYTES,
      );
      expect(((bitrate + AUDIO_BITRATE) * seconds) / 8).toBeLessThan(
        CAPTURE_MAX_OUTPUT_BYTES,
      );
      expect(bitrate).toBeGreaterThan(videoBitrate(resolution) / 2);
    },
  );

  it("records short clips in full quality, and never with a senseless rate", () => {
    expect(recordingBitrate(1080, 30, CAPTURE_MAX_OUTPUT_BYTES)).toBe(
      10_000_000,
    );
    expect(recordingBitrate(720, 30, CAPTURE_MAX_OUTPUT_BYTES)).toBe(6_000_000);
    expect(recordingBitrate(720, 30, 17)).toBe(1_000_000);
  });
});

describe("files without a picture", () => {
  it("are told from those with one, and from everything else", () => {
    for (const format of ["mp3", "m4a", "wav"]) {
      expect(isSoundFormat(format)).toBe(true);
      expect(isExportFormat(format)).toBe(true);
    }
    for (const format of ["mp4", "webm"]) {
      expect(isSoundFormat(format)).toBe(false);
      expect(isExportFormat(format)).toBe(true);
    }
    for (const format of ["", "ogg", "MP3", "toString", "constructor"]) {
      expect(isSoundFormat(format)).toBe(false);
      expect(isExportFormat(format)).toBe(false);
    }
  });

  it("need as much room for each side", () => {
    expect(soundBitrate("mp3")).toBe(192_000);
    expect(soundBitrate("m4a", 1)).toBe(96_000);
    // Two bytes for every moment of each side.
    expect(soundBitrate("wav")).toBe(48_000 * 2 * 16);
    expect(soundBitrate("wav", 1)).toBe(48_000 * 16);
    const hour = 3_600;
    expect(fileSize(soundBytes(hour, "mp3", 1))).toBe("41.2 MB");
    expect(fileSize(soundBytes(hour, "wav"))).toBe("659.2 MB");
  });

  it("can be as long as anybody likes", () => {
    const [half, more] = [30 * 60, 30 * 60 + 1];
    expect(fitsOneClip(half)).toBe(true);
    expect(fitsOneClip(more)).toBe(false);
    expect(fitsOneClip(more, { audioOnly: false })).toBe(false);
    // A whole day is no problem for something that is only heard.
    expect(fitsOneClip(86_400, { audioOnly: true })).toBe(true);
    expect(soundBytes(86_400, "mp3")).toBeLessThan(SOUND_MAX_OUTPUT_BYTES);
  });
});

it("writes sizes as people read them", () => {
  expect(fileSize(BATCH_ARCHIVE_MAX_BYTES)).toBe("2.0 GB");
  expect(fileSize(1.44 * 1024 ** 3)).toBe("1.4 GB");
  expect(fileSize(190.25 * 1024 ** 2)).toBe("190.3 MB");
  expect(fileSize(700)).toBe("1 KB");
});
