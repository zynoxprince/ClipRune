import { describe, expect, it } from "vitest";
import {
  BATCH_ARCHIVE_MAX_BYTES,
  CAPTURE_MAX_OUTPUT_BYTES,
} from "../src/lib/export-budget";
import {
  AUDIO_BITRATE,
  largestBytes,
  maxExportSeconds,
  recordingBitrate,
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

it("writes sizes as people read them", () => {
  expect(fileSize(BATCH_ARCHIVE_MAX_BYTES)).toBe("2.0 GB");
  expect(fileSize(1.44 * 1024 ** 3)).toBe("1.4 GB");
  expect(fileSize(190.25 * 1024 ** 2)).toBe("190.3 MB");
  expect(fileSize(700)).toBe("1 KB");
});
