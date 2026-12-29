import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import type { Project } from "../src/lib/types";
import { fromMenu } from "./helpers/menu";

async function previewColor(page: Page) {
  return page.locator(".preview-canvas").evaluate((canvas) => {
    const element = canvas as HTMLCanvasElement;
    return Array.from(
      element
        .getContext("2d")!
        .getImageData(element.width / 2, element.height / 3, 1, 1).data,
    ).slice(0, 3);
  });
}

function dominant(pixel: readonly number[]) {
  const greatest = Math.max(...pixel);
  const index = pixel.findIndex((value) => value === greatest);
  return greatest > 200 &&
    pixel.every((value, channel) => channel === index || value < 40)
    ? index
    : -1;
}

async function backup(page: Page): Promise<Project> {
  const pending = page.waitForEvent("download");
  await fromMenu(page, "Download a backup");
  return JSON.parse(await fs.readFile((await (await pending).path())!, "utf8"));
}

test("manual focus points animate preview and trimmed export, stay clip-specific, and survive backup", async ({
  page,
}, testInfo) => {
  const source = testInfo.outputPath("pan-source.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=0xff0000:size=960x540:rate=30:duration=4",
    "-vf",
    "drawbox=x=320:y=0:w=320:h=540:color=0x00ff00:t=fill,drawbox=x=640:y=0:w=320:h=540:color=0x0000ff:t=fill",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    source,
  ]);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(source);
  await expect(page.getByLabel("Project name")).toHaveValue("pan-source");
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds").fill("3");
  await page.getByLabel("Clip start seconds").fill("1");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  // The only clip there is doesn't have to be told apart from others.
  await expect(
    page.getByRole("button", { name: "This clip", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Video playhead").fill("1");
  await page
    .getByRole("button", { name: "Add focus point", exact: true })
    .click();
  await page.getByLabel("Horizontal focus", { exact: true }).fill("0");
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect.poll(async () => dominant(await previewColor(page))).toBe(0);

  await page.getByLabel("Video playhead").fill("3");
  await page.getByLabel("Horizontal focus", { exact: true }).fill("100");
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect.poll(async () => dominant(await previewColor(page))).toBe(2);
  await page.getByLabel("Video playhead").fill("2");
  await expect(
    page.getByLabel("Horizontal focus", { exact: true }),
  ).toHaveValue("50");
  await expect.poll(async () => dominant(await previewColor(page))).toBe(1);
  expect(
    (
      await new AxeBuilder({ page })
        .exclude("nextjs-portal")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);

  await page.screenshot({
    path: testInfo.outputPath("focus-points-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pendingVideo = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const exported = await pendingVideo;
  const file = (await exported.path())!;
  const info = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,nb_read_frames,r_frame_rate",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(info.streams[0]).toMatchObject({
    codec_name: "h264",
    nb_read_frames: "60",
    r_frame_rate: "30/1",
  });
  for (const [time, color] of [
    [0.1, 0],
    [1, 1],
    [1.9, 2],
  ]) {
    const pixels = execFileSync("ffmpeg", [
      "-v",
      "error",
      "-ss",
      String(time),
      "-i",
      file,
      "-frames:v",
      "1",
      "-vf",
      "crop=2:2:360:400,format=rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ]);
    expect(dominant(Array.from(pixels.subarray(0, 3)))).toBe(color);
  }
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  const saved = await backup(page);
  expect(saved.cropKeyframes).toBeUndefined();
  expect(saved.clips[0].appearance?.cropKeyframes).toEqual([
    { time: 1, x: 0, y: 50 },
    { time: 3, x: 100, y: 50 },
  ]);

  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await expect(page.getByRole("list", { name: "Focus points" })).toHaveCount(0);
  await expect(
    page.getByLabel("Horizontal focus", { exact: true }),
  ).toHaveValue("50");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(2);

  // Focus points follow one shot. So with "All clips", too, a change is for the
  // track that can be seen, and never wipes the one of another clip.
  await page.getByRole("button", { name: "All clips", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(
    page.getByText("Changes here are for this clip only."),
  ).toBeVisible();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await page.getByRole("button", { name: "All clips", exact: true }).click();
  await expect(page.getByRole("list", { name: "Focus points" })).toHaveCount(0);
  await expect(
    page.getByText("One clip has focus points of its own and stays as it is."),
  ).toBeVisible();
  await page.getByLabel("Horizontal focus", { exact: true }).fill("25");
  const shared = await backup(page);
  expect(shared.cropX).toBe(25);
  expect(shared.clips[0].appearance?.cropKeyframes).toEqual(
    saved.clips[0].appearance?.cropKeyframes,
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Focus points" }).getByRole("listitem"),
  ).toHaveCount(2);
  await page
    .getByRole("button", { name: "Jump to focus point at 00:03.000" })
    .click();
  await expect(page.getByLabel("Video playhead")).toHaveValue("3");
  await expect.poll(async () => dominant(await previewColor(page))).toBe(2);
  await page
    .getByRole("button", { name: "Clear focus points", exact: true })
    .click();
  await expect(
    page.getByLabel("Horizontal focus", { exact: true }),
  ).toHaveValue("100");
  await expect.poll(async () => dominant(await previewColor(page))).toBe(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  // On phones the layout controls live under the Style tab.
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Add focus point", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("focus-points-mobile.png"),
    fullPage: true,
  });
});
