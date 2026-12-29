import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { fromMenu } from "./helpers/menu";
test("clip-specific styles survive selection, undo, global changes and refresh", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page
    .getByRole("button", { name: "Keep it simple. Clean", exact: true })
    .click();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "1:1 Square", exact: true }).click();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "1 / 1",
  );
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "9 / 16",
  );
  await page.getByRole("button", { name: "Captions", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "MAKE IT HAPPEN Spotlight", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(
    page.getByRole("button", { name: "Keep it simple. Clean", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "All clips", exact: true }).click();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "4:5 Portrait", exact: true }).click();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "4 / 5",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "1 / 1",
  );
  const download = page.waitForEvent("download");
  await fromMenu(page, "Download a backup");
  const file = await download;
  const project = JSON.parse(await fs.readFile((await file.path())!, "utf8"));
  expect(project.aspect).toBe("9:16");
  expect(project.clips[0].appearance).toMatchObject({
    aspect: "1:1",
    captionStyle: "clean",
  });
  expect(project.clips[1].appearance).toBeUndefined();
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "1 / 1",
  );
  await page
    .getByRole("button", {
      name: "Use project defaults for this clip",
      exact: true,
    })
    .click();
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "9 / 16",
  );
});

test("style targets recover after undo and saved styles can be reused across clips", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "All clips", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Keep it simple. Clean", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Keep it simple. Clean", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await page.getByLabel("Text size", { exact: true }).fill("8");
  await page
    .getByRole("button", { name: "Save this style for other videos" })
    .click();
  await page.getByLabel("Name of the style").fill("Reusable style");
  await page.getByRole("button", { name: "Save style", exact: true }).click();
  const size = async (clip: RegExp, value: string) => {
    await page.getByRole("button", { name: "Captions", exact: true }).click();
    await page.getByRole("button", { name: clip }).click();
    await expect(page.getByLabel("Text size", { exact: true })).toHaveValue(
      value,
    );
    await page.getByRole("button", { name: "Templates", exact: true }).click();
  };
  const reuse = page.getByRole("button", {
    name: "Reusable style",
    exact: true,
  });
  await size(/CLIP 02/, "6");
  await expect(reuse).toHaveAttribute("aria-pressed", "false");
  await reuse.click();
  await expect(reuse).toHaveAttribute("aria-pressed", "true");
  await size(/CLIP 02/, "8");
  await size(/CLIP 03/, "6");
  await page.getByRole("button", { name: "All clips", exact: true }).click();
  await reuse.click();
  await size(/CLIP 03/, "8");
});

test("paused seeking redraws the decoded destination frame", async ({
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
  await page.getByRole("button", { name: "16:9 YouTube", exact: true }).click();
  const preview = page.locator(".preview-canvas");
  const before = await preview.evaluate((canvas) =>
    (canvas as HTMLCanvasElement).toDataURL(),
  );
  await page
    .getByRole("slider", { name: "Video playhead", exact: true })
    .fill("4");
  await expect
    .poll(() =>
      page.locator("video.source-video").evaluate((video) => {
        const source = video as HTMLVideoElement;
        return !source.seeking && source.currentTime === 4;
      }),
    )
    .toBe(true);
  await expect
    .poll(() =>
      preview.evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL()),
    )
    .not.toBe(before);
  await expect
    .poll(() =>
      preview.evaluate((canvas) => {
        const rendered = canvas as HTMLCanvasElement;
        const video = document.querySelector(
          "video.source-video",
        ) as HTMLVideoElement;
        const expected = document.createElement("canvas");
        expected.width = rendered.width;
        expected.height = rendered.height;
        // Source and preview have the same aspect ratio; compare the decoded frame.
        const sourceAspect = video.videoWidth / video.videoHeight;
        const cropHeight =
          video.videoWidth / (rendered.width / rendered.height);
        const context = expected.getContext("2d")!;
        if (sourceAspect < rendered.width / rendered.height) {
          context.drawImage(
            video,
            0,
            (video.videoHeight - cropHeight) / 2,
            video.videoWidth,
            cropHeight,
            0,
            0,
            rendered.width,
            rendered.height,
          );
        } else {
          const cropWidth =
            (video.videoHeight * rendered.width) / rendered.height;
          context.drawImage(
            video,
            (video.videoWidth - cropWidth) / 2,
            0,
            cropWidth,
            video.videoHeight,
            0,
            0,
            rendered.width,
            rendered.height,
          );
        }
        return rendered.toDataURL() === expected.toDataURL();
      }),
    )
    .toBe(true);
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
});
