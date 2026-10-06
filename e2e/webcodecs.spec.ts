import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";

type StreamInfo = {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  nb_read_frames?: string;
};
function probe(file: string): {
  streams: StreamInfo[];
  format: { duration: string };
} {
  return JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames:format=duration",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
}
async function openClip(
  page: Page,
  filename: string,
  start: number,
  end: number,
) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures", filename));
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip start seconds").fill(String(start));
  await page.getByLabel("Clip end seconds").fill(String(end));
}
async function exportDownload(page: Page, format: "mp4" | "webm") {
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption(format);
  await expect(page.getByLabel("Export method", { exact: true })).toHaveValue(
    "auto",
  );
  const result = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const downloaded = await result;
  expect(downloaded.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
  await expect(
    page.getByText("Your video is ready. Check your browser’s downloads."),
  ).toBeVisible();
  return (await downloaded.path())!;
}

test("direct WebM keeps exact nonzero trim, frame cadence, audio content, and fit background", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: undefined,
    });
  });
  await openClip(page, "three-tone-video.mp4", 4.25, 6.25);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page
    .getByRole("button", { name: "Fit whole video", exact: true })
    .click();
  await page.getByLabel("Background color", { exact: true }).fill("#123456");
  const file = await exportDownload(page, "webm");
  const metadata = probe(file);
  expect(
    metadata.streams.find((stream) => stream.codec_type === "video"),
  ).toMatchObject({
    codec_name: "vp9",
    width: 720,
    height: 1280,
    r_frame_rate: "30/1",
    nb_read_frames: "60",
  });
  expect(
    metadata.streams.find((stream) => stream.codec_type === "audio")
      ?.codec_name,
  ).toBe("opus");
  expect(Math.abs(Number(metadata.format.duration) - 2)).toBeLessThan(0.08);

  const audio = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    file,
    "-ss",
    "0.25",
    "-t",
    "1",
    "-vn",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-f",
    "f32le",
    "pipe:1",
  ]);
  let crossings = 0;
  let power = 0;
  let previous = audio.readFloatLE(0);
  const sampleCount = audio.length / 4;
  for (let index = 1; index < sampleCount; index++) {
    const current = audio.readFloatLE(index * 4);
    if (previous <= 0 && current > 0) crossings++;
    power += current * current;
    previous = current;
  }
  const frequency = crossings / (sampleCount / 48_000);
  expect(Math.sqrt(power / sampleCount)).toBeGreaterThan(0.03);
  expect(frequency).toBeGreaterThan(875);
  expect(frequency).toBeLessThan(885);

  const pixel = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    file,
    "-frames:v",
    "1",
    "-vf",
    "crop=2:2:10:10,format=rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  ]);
  for (const [index, expected] of [18, 52, 86].entries())
    expect(Math.abs(pixel[index] - expected)).toBeLessThan(10);
});

test("direct MP4 exports a video-only source without MediaRecorder or audio encoders", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, "AudioEncoder", {
      configurable: true,
      value: undefined,
    });
  });
  await openClip(page, "video-only.mp4", 8.25, 9.25);
  const file = await exportDownload(page, "mp4");
  const metadata = probe(file);
  expect(metadata.streams).toHaveLength(1);
  expect(metadata.streams[0]).toMatchObject({
    codec_type: "video",
    codec_name: "h264",
    width: 720,
    height: 1280,
    r_frame_rate: "30/1",
    nb_read_frames: "30",
  });
  expect(Math.abs(Number(metadata.format.duration) - 1)).toBeLessThan(0.05);
});

test("automatic export falls back to recording when WebCodecs is unavailable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "VideoEncoder", {
      configurable: true,
      value: undefined,
    });
    const OriginalRecorder = window.MediaRecorder;
    (window as Window & { recorderStarts?: number }).recorderStarts = 0;
    window.MediaRecorder = new Proxy(OriginalRecorder, {
      construct(target, args) {
        const tracked = window as Window & { recorderStarts?: number };
        tracked.recorderStarts = (tracked.recorderStarts ?? 0) + 1;
        return Reflect.construct(target, args);
      },
    });
  });
  await openClip(page, "three-tone-video.mp4", 0, 1);
  const file = await exportDownload(page, "webm");
  expect(
    await page.evaluate(
      () => (window as Window & { recorderStarts?: number }).recorderStarts,
    ),
  ).toBe(1);
  const metadata = probe(file);
  expect(
    metadata.streams.find((stream) => stream.codec_type === "video"),
  ).toMatchObject({ width: 720, height: 1280 });
  expect(
    metadata.streams.find((stream) => stream.codec_type === "audio")
      ?.codec_name,
  ).toBe("opus");
});
