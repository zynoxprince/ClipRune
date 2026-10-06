import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";

function captionPixels(file: string, time: number) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-ss",
      String(time),
      "-i",
      file,
      "-frames:v",
      "1",
      "-vf",
      "crop=720:320:0:800,format=rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { maxBuffer: 2 * 1024 * 1024 },
  );
  expect(pixels.length, `No video frame at ${time}s`).toBe(720 * 320 * 3);
  let caption = 0;
  for (let index = 0; index < pixels.length; index += 3) {
    // Default Pop captions are lime; the synthetic video is solid dark blue.
    if (
      pixels[index] > 140 &&
      pixels[index + 1] > 180 &&
      pixels[index + 2] < 175
    )
      caption++;
  }
  return caption;
}

test("automatic export keeps later captions when audio outlasts the video track", async ({
  page,
}, testInfo) => {
  const fixture = testInfo.outputPath("short-video-long-audio.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=0x203040:size=320x180:rate=30:duration=1",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000:duration=4",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "30",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    fixture,
  ]);
  const source = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,duration:format=duration",
        "-of",
        "json",
        fixture,
      ],
      { encoding: "utf8" },
    ),
  ) as {
    streams: { codec_type: string; duration: string }[];
    format: { duration: string };
  };
  expect(
    Number(
      source.streams.find((stream) => stream.codec_type === "video")?.duration,
    ),
  ).toBe(1);
  expect(Number(source.format.duration)).toBe(4);

  await page.addInitScript(() => {
    const browser = window as typeof window & { recordingStarts: number };
    browser.recordingStarts = 0;
    browser.MediaRecorder = new Proxy(browser.MediaRecorder, {
      construct(target, args) {
        browser.recordingStarts++;
        return Reflect.construct(target, args);
      },
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await page
    .getByRole("button", { name: "Add transcript", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Or paste a transcript")
    .fill("1\n00:00:01,500 --> 00:00:02,800\nTAIL CAPTION");
  await page
    .getByRole("button", { name: "Use transcript", exact: true })
    .click();
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("webm");
  await expect(page.getByLabel("Export method", { exact: true })).toHaveValue(
    "auto",
  );
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const output = (await (await downloaded).path())!;
  expect(
    await page.evaluate(
      () =>
        (window as typeof window & { recordingStarts: number }).recordingStarts,
    ),
  ).toBe(1);
  // The selected caption starts after the final encoded source-video sample.
  // A native conversion that merely reports container/audio duration as success
  // has no frame here; compatibility recording must render this caption afresh.
  expect(captionPixels(output, 0.3)).toBe(0);
  expect(captionPixels(output, 2)).toBeGreaterThan(100);
  await expect(
    page.getByText("Your video is ready. Check your browser’s downloads."),
  ).toBeVisible();
});
