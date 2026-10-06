import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { measureAudioTransition } from "./helpers/audio-transition";

type HybridProbe = {
  commands: string[][];
  intermediate?: number[];
};

test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as typeof window & {
      hybridProbe?: HybridProbe;
    };
    // Exercise the common Linux Chromium capability combination even on a
    // machine with native AAC support; Opus support remains the browser's own.
    const supported = browser.AudioEncoder.isConfigSupported.bind(
      browser.AudioEncoder,
    );
    browser.AudioEncoder.isConfigSupported = (config) =>
      config.codec.startsWith("mp4a") || config.codec === "aac"
        ? Promise.resolve({ supported: false, config })
        : supported(config);
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: undefined,
    });
    const probe: HybridProbe = { commands: [] };
    browser.hybridProbe = probe;
    const original = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message: unknown,
      ...rest: unknown[]
    ) {
      const request = message as {
        type?: string;
        data?: { args?: string[]; path?: string; data?: Uint8Array };
      };
      if (request?.type === "EXEC" && request.data?.args)
        probe.commands.push([...request.data.args]);
      if (
        request?.type === "WRITE_FILE" &&
        request.data?.path === "input.mp4" &&
        request.data.data instanceof Uint8Array &&
        request.data.data.byteLength <= 5 * 1024 * 1024
      ) {
        // Copy this small synthetic intermediate before postMessage transfers
        // its buffer; packet hashes prove the video survives conversion intact.
        probe.intermediate = Array.from(request.data.data);
      }
      return Reflect.apply(original, this, [message, ...rest]);
    };
  });
});

async function openHybridClip(page: Page) {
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
  await page.getByLabel("Clip end seconds").fill("4.5");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  await expect(page.getByLabel("Export method", { exact: true })).toHaveValue(
    "auto",
  );
}

async function downloadHybrid(page: Page, outputPath: string) {
  const pending = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.mp4$/);
  await download.saveAs(outputPath);
  await expect(
    page.getByText("Your video is ready. Check your browser’s downloads."),
  ).toBeVisible();
  return outputPath;
}

function inspectOutput(file: string) {
  const metadata: {
    streams: {
      codec_type: string;
      codec_name: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      nb_read_frames?: string;
      start_time: string;
      duration: string;
    }[];
    format: { start_time: string; duration: string };
  } = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,start_time,duration:format=start_time,duration",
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
  const audio = metadata.streams.find(
    (stream) => stream.codec_type === "audio",
  );
  expect(metadata.streams).toHaveLength(2);
  expect(video).toMatchObject({
    codec_name: "h264",
    width: 720,
    height: 1280,
    r_frame_rate: "30/1",
    nb_read_frames: "30",
  });
  expect(audio?.codec_name).toBe("aac");
  expect(Math.abs(Number(video?.start_time))).toBeLessThan(0.001);
  expect(Math.abs(Number(video?.duration) - 1)).toBeLessThan(0.04);
  expect(Math.abs(Number(metadata.format.duration) - 1)).toBeLessThan(0.08);
  const transition = measureAudioTransition(file);
  expect(Math.abs(transition.firstDecodedTime)).toBeLessThan(0.001);
  expect(Math.abs(transition.transitionTime - 0.5)).toBeLessThanOrEqual(0.03);
  return { metadata, transition };
}

function videoPacketHashes(file: string): string[] {
  const result: { packets: { data_hash: string }[] } = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_packets",
        "-show_data_hash",
        "sha256",
        "-show_entries",
        "packet=data_hash",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  return result.packets.map((packet) => packet.data_hash);
}

async function assertCopyCommand(page: Page) {
  const probe = await page.evaluate(
    () => (window as Window & { hybridProbe?: HybridProbe }).hybridProbe,
  );
  expect(probe?.commands).toHaveLength(1);
  expect(probe?.commands[0]).toEqual([
    "-i",
    "input.mp4",
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "output.mp4",
  ]);
  return probe!;
}

test("hybrid MP4 preserves encoded video and the trimmed audio transition", async ({
  page,
}, testInfo) => {
  await openHybridClip(page);
  const file = await downloadHybrid(page, testInfo.outputPath("hybrid.mp4"));
  const measurements = inspectOutput(file);
  const probe = await assertCopyCommand(page);
  expect(probe.intermediate?.length).toBeGreaterThan(0);
  const intermediate = testInfo.outputPath("native-avc-opus.mp4");
  writeFileSync(intermediate, Buffer.from(probe.intermediate!));
  const before = videoPacketHashes(intermediate);
  expect(before).toHaveLength(30);
  expect(videoPacketHashes(file)).toEqual(before);
  await testInfo.attach("hybrid-output-measurements", {
    body: JSON.stringify(measurements, null, 2),
    contentType: "application/json",
  });
});

test("hybrid converter download cancellation permits a clean retry", async ({
  page,
}, testInfo) => {
  await openHybridClip(page);
  let arrived = false;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pattern = "**/ffmpeg/ffmpeg-core.wasm";
  await page.route(pattern, async (route) => {
    arrived = true;
    await gate;
    await route.abort().catch(() => {});
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  try {
    await page
      .getByRole("button", { name: "Export video", exact: true })
      .click();
    await expect.poll(() => arrived, { timeout: 30_000 }).toBe(true);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Export video", exact: true }),
    ).toBeEnabled();
    expect(downloads).toBe(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
  const file = await downloadHybrid(
    page,
    testInfo.outputPath("hybrid-retry.mp4"),
  );
  expect(downloads).toBe(1);
  inspectOutput(file);
  await assertCopyCommand(page);
});
