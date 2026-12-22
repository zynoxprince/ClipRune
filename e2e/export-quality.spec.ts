import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";

/** What notifications said, as "title: body". */
type Told = { told: string[] };
/** Headless pages are always visible, so this only says that they are not. */
const see = (page: Page, state: "visible" | "hidden") =>
  page.evaluate((visibilityState) => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibilityState,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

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

test("a recording waits while its tab is hidden, and is complete", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByLabel("Clip end seconds").fill("14");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format").selectOption("webm");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  await expect(page.getByText(/Rendering your clip/)).toBeVisible();
  await expect(page.getByText("Keep this tab visible.")).toBeVisible();
  await expect(page).toHaveTitle(/^\d+% Exporting · ClipRune$/);
  await see(page, "hidden");
  await expect(
    page.getByText(/Waiting until this tab is visible/),
  ).toBeVisible();
  await expect(page).toHaveTitle("Waiting for this tab · ClipRune");
  // Longer than the clip, so what is recorded meanwhile would show.
  await page.waitForTimeout(3500);
  await expect(
    page.getByText(/Waiting until this tab is visible/),
  ).toBeVisible();

  const download = page.waitForEvent("download");
  await see(page, "visible");
  const file = (await (await download).path())!;
  await expect(page).toHaveTitle(/^ClipRune — /);
  const seconds = Number(
    execFileSync("ffprobe", [
      ...["-v", "error", "-show_entries", "format=duration"],
      ...["-of", "csv=p=0", file],
    ]).toString(),
  );
  expect(Math.abs(seconds - 3)).toBeLessThan(0.15);
});

test("an export goes on in a hidden tab, and its title says when it is done", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.addInitScript(() => {
    const told: string[] = [];
    Object.assign(window, { told });
    // Playwright cannot look at notifications of the system.
    window.Notification = class {
      static permission = "granted";
      onclick = null;
      constructor(title: string, { body }: { body: string }) {
        told.push(`${title}: ${body}`);
      }
      close() {}
    } as unknown as typeof Notification;
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format").selectOption("webm");
  await see(page, "hidden");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  await download;
  await expect(page).toHaveTitle("Your video is ready · ClipRune");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Told).told))
    .toEqual([expect.stringMatching(/^Your video is ready: ./)]);
  await see(page, "visible");
  await expect(page).toHaveTitle(/^ClipRune — /);
});
