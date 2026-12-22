import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
test("full HD export contains H264/AAC at the requested dimensions", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await expect(page.getByLabel("Project name")).toBeVisible();
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Resolution", { exact: true }).selectOption("1080");
  await expect(page.getByText(/1080 × 1920 pixels/)).toBeVisible();
  const file = page.waitForEvent("download", { timeout: 90000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const download = await file;
  const info = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_name,codec_type,width,height",
        "-of",
        "json",
        (await download.path())!,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(
    info.streams.find((s: { codec_type: string }) => s.codec_type === "video"),
  ).toMatchObject({ codec_name: "h264", width: 1080, height: 1920 });
  expect(
    info.streams.find((s: { codec_type: string }) => s.codec_type === "audio")
      .codec_name,
  ).toBe("aac");
});

test("MP4 converter download can be cancelled and retried", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    const supported = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime) =>
      !mime.startsWith("video/mp4") && supported(mime);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByLabel("Clip start seconds").fill("0");
  await page.getByLabel("Clip end seconds").fill("1");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  let arrived = false;
  let release: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/ffmpeg/*/ffmpeg-core.wasm", async (route) => {
    arrived = true;
    await wait;
    await route.abort().catch(() => {});
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  await expect.poll(() => arrived, { timeout: 15000 }).toBe(true);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Export video", exact: true }),
  ).toBeEnabled();
  expect(downloads).toBe(0);
  release();
  await page.unroute("**/ffmpeg/*/ffmpeg-core.wasm");
  const download = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/\.mp4$/);
  expect(downloads).toBe(1);
});

test("hidden-tab recording stops with a clear recovery message", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format").selectOption("webm");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  await expect(page.getByText(/Rendering your clip/)).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(
    page.getByRole("alert").filter({ hasText: "this tab was hidden" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export video", exact: true }),
  ).toBeEnabled();
});
