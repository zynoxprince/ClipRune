import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { haveCores } from "./helpers/cores";
import { fromMenu } from "./helpers/menu";

test("undo and redo keep the attached source metadata and discard its old waveform", async ({
  page,
}, testInfo) => {
  const landscape = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
  const portrait = testInfo.outputPath("portrait-original.mp4");
  await fs.mkdir(path.dirname(portrait), { recursive: true });
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    landscape,
    "-vf",
    "transpose=1",
    "-c:v",
    "libx264",
    "-crf",
    "38",
    "-c:a",
    "copy",
    portrait,
  ]);
  // On this device, nothing is heard before somebody asks for it.
  await haveCores(page, 2);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(portrait);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  // An upright video fills an upright frame, so there is nothing to aim.
  await expect(page.getByText(/^All of your video is seen\./)).toBeVisible();
  await expect(page.getByText("Aim it by hand")).toHaveCount(0);
  await page.getByRole("button", { name: "Show audio waveform" }).click();
  await expect(page.locator(".audio-peaks")).toBeVisible();

  await page.getByLabel("Project name", { exact: true }).fill("Keep this edit");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "portrait-original",
  );
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles({
      name: "landscape-replacement.mp4",
      mimeType: "video/mp4",
      buffer: await fs.readFile(landscape),
    });
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();

  const expectCurrentSource = async () => {
    await expect(
      page.getByLabel("Horizontal focus", { exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("320 × 180", { exact: true })).toBeVisible();
    await expect(
      page.getByText("landscape-replacement.mp4", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".audio-peaks")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Show audio waveform" }),
    ).toBeVisible();
  };
  await expectCurrentSource();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "Keep this edit",
  );
  await expectCurrentSource();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "portrait-original",
  );
  await expectCurrentSource();
  await page.getByRole("button", { name: "Redo", exact: true }).click();

  const downloaded = page.waitForEvent("download");
  await fromMenu(page, "Download a backup");
  const backup = JSON.parse(
    await fs.readFile((await (await downloaded).path())!, "utf8"),
  );
  expect(backup).toMatchObject({
    name: "Keep this edit",
    width: 320,
    height: 180,
    fileName: "landscape-replacement.mp4",
    demo: false,
  });
  expect(backup.waveform).toBeUndefined();
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "Keep this edit",
  );
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await expectCurrentSource();
  await expect
    .poll(() =>
      page
        .locator(".source-video")
        .evaluate((video) => [
          (video as HTMLVideoElement).videoWidth,
          (video as HTMLVideoElement).videoHeight,
        ]),
    )
    .toEqual([320, 180]);
});
