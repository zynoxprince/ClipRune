import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { measureAudioTransition } from "./helpers/audio-transition";
import { unfold } from "./helpers/menu";

test("compatibility MP4 conversion keeps 30fps and the trimmed audio transition", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const browser = window as typeof window & {
      compatibilityCommands?: string[][];
      compatibilityRecorders?: number;
    };
    browser.compatibilityCommands = [];
    browser.compatibilityRecorders = 0;
    const Recorder = MediaRecorder;
    const supported = Recorder.isTypeSupported.bind(Recorder);
    Recorder.isTypeSupported = (mime) =>
      !mime.startsWith("video/mp4") && supported(mime);
    window.MediaRecorder = new Proxy(Recorder, {
      construct(target, args) {
        browser.compatibilityRecorders =
          (browser.compatibilityRecorders ?? 0) + 1;
        return Reflect.construct(target, args);
      },
    });
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message: unknown,
      ...rest: unknown[]
    ) {
      const request = message as { type?: string; data?: { args?: string[] } };
      if (request?.type === "EXEC" && request.data?.args)
        browser.compatibilityCommands?.push([...request.data.args]);
      return Reflect.apply(original, this, [message, ...rest]);
    };
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(
      path.join(process.cwd(), "e2e/fixtures/three-tone-video.mp4"),
    );
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip start seconds").fill("3.5");
  await page.getByLabel("Clip end seconds").fill("5.5");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  await unfold(page, "If something looks wrong");
  await page
    .getByLabel("Export method", { exact: true })
    .selectOption("capture");
  const pending = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.mp4$/);
  const file = testInfo.outputPath("compatibility.mp4");
  await download.saveAs(file);
  const metadata: {
    streams: {
      codec_type: string;
      codec_name: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      nb_read_frames?: string;
    }[];
    format: { duration: string };
  } = JSON.parse(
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
  const video = metadata.streams.find(
    (stream) => stream.codec_type === "video",
  );
  expect(video).toMatchObject({
    codec_name: "h264",
    width: 720,
    height: 1280,
    r_frame_rate: "30/1",
  });
  expect(Math.abs(Number(video?.nb_read_frames) - 60)).toBeLessThanOrEqual(3);
  expect(
    metadata.streams.find((stream) => stream.codec_type === "audio")
      ?.codec_name,
  ).toBe("aac");
  expect(Math.abs(Number(metadata.format.duration) - 2)).toBeLessThan(0.12);
  const transition = measureAudioTransition(file);
  expect(Math.abs(transition.transitionTime - 0.5)).toBeLessThanOrEqual(0.1);

  const telemetry = await page.evaluate(() => {
    const browser = window as Window & {
      compatibilityCommands?: string[][];
      compatibilityRecorders?: number;
    };
    return {
      commands: browser.compatibilityCommands,
      recorders: browser.compatibilityRecorders,
    };
  });
  expect(telemetry.recorders).toBe(1);
  expect(telemetry.commands).toHaveLength(1);
  const command = telemetry.commands![0];
  expect(
    command.slice(command.indexOf("-c:v"), command.indexOf("-c:v") + 2),
  ).toEqual(["-c:v", "libx264"]);
  expect(
    command.slice(command.indexOf("-r"), command.indexOf("-r") + 2),
  ).toEqual(["-r", "30"]);
  await testInfo.attach("compatibility-output-measurements", {
    body: JSON.stringify({ metadata, transition, telemetry }, null, 2),
    contentType: "application/json",
  });
});
