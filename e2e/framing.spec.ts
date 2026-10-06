import { test, expect } from "@playwright/test";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
test("fit layout preserves source edges and exports the selected background", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page
    .getByRole("button", { name: "Fit whole video", exact: true })
    .click();
  await page.getByLabel("Background color", { exact: true }).fill("#123456");
  await expect
    .poll(() =>
      page
        .locator(".preview-canvas")
        .evaluate((canvas) =>
          Array.from(
            (canvas as HTMLCanvasElement)
              .getContext("2d")!
              .getImageData(10, 10, 1, 1).data,
          ),
        ),
    )
    .toEqual([18, 52, 86, 255]);
  await page.getByLabel("Background", { exact: true }).selectOption("blur");
  await expect
    .poll(() =>
      page
        .locator(".preview-canvas")
        .evaluate((canvas) =>
          Array.from(
            (canvas as HTMLCanvasElement)
              .getContext("2d")!
              .getImageData(10, 10, 1, 1).data,
          ),
        ),
    )
    .not.toEqual([18, 52, 86, 255]);
  await page.getByLabel("Background", { exact: true }).selectOption("solid");
  expect(
    (
      await new AxeBuilder({ page })
        .exclude("nextjs-portal")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds").fill("1");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("webm");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const downloaded = await file;
  const pixel = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    (await downloaded.path())!,
    "-frames:v",
    "1",
    "-vf",
    "crop=2:2:10:10,format=rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  ]);
  expect(Math.abs(pixel[0] - 18)).toBeLessThan(10);
  expect(Math.abs(pixel[1] - 52)).toBeLessThan(10);
  expect(Math.abs(pixel[2] - 86)).toBeLessThan(10);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Fit whole video", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByLabel("Background color", { exact: true }),
  ).toHaveValue("#123456");
});
