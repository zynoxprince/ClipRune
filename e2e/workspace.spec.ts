import path from "node:path";
import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const CAPTIONS =
  "1\n00:00:00,000 --> 00:00:03,000\nHello from Clip Rune.\n\n2\n00:00:03,000 --> 00:00:06,000\nclip rune makes something great.";

async function importVideo(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
}
/** Let a file go over the window, the way a person would. */
async function drop(page: Page, name: string, type: string, content: Buffer) {
  const files = await page.evaluateHandle(
    ({ name, type, bytes }) => {
      const transfer = new DataTransfer();
      const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
      transfer.items.add(new File([data], name, { type }));
      return transfer;
    },
    { name, type, bytes: content.toString("base64") },
  );
  await page.dispatchEvent("body", "dragenter", { dataTransfer: files });
  await page.dispatchEvent("body", "dragover", { dataTransfer: files });
  await expect(page.locator(".drop-overlay")).toBeVisible();
  await page.dispatchEvent("body", "drop", { dataTransfer: files });
  await expect(page.locator(".drop-overlay")).toHaveCount(0);
}
const countCovers = () =>
  new Promise<number>((resolve, reject) => {
    const opening = indexedDB.open("cliprune-covers");
    // Asking too early must not create an empty database in the app's place.
    opening.onupgradeneeded = () => opening.transaction?.abort();
    opening.onerror = () => resolve(0);
    opening.onsuccess = () => {
      const database = opening.result;
      const count = database
        .transaction("covers")
        .objectStore("covers")
        .count();
      count.onerror = () => reject(count.error);
      count.onsuccess = () => {
        database.close();
        resolve(count.result);
      };
    };
  });
/** Whether a canvas shows a real picture instead of one flat color. */
const isPicture = (canvas: HTMLCanvasElement) => {
  const context = canvas.getContext("2d");
  if (!context || !canvas.width) return false;
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 4 * 97)
    if (data[i + 3])
      seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  return seen.size > 8;
};

test("captions dropped on the editor are added, then corrected at once", async ({
  page,
}) => {
  await importVideo(page);
  // Nothing hidden may make the page wider than the window.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await drop(page, "talk.srt", "application/x-subrip", Buffer.from(CAPTIONS));
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Hello from Clip Rune.",
  );
  await page.getByRole("button", { name: "Find and replace" }).click();
  await page.getByLabel("Search transcript").fill("clip rune");
  await page.getByLabel("Replace with").fill("ClipRune");
  await page.getByRole("button", { name: "Replace all 2" }).click();
  await page.getByLabel("Search transcript").fill("");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Hello from ClipRune.",
  );
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "ClipRune makes something great.",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Hello from Clip Rune.",
  );
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "clip rune makes something great.",
  );
});

test("a dropped video starts a project and its picture stays in the list", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Import a video", exact: true }),
  ).toBeVisible();
  await drop(page, "test-video.mp4", "video/mp4", await fs.readFile(fixture));
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  const card = page.locator("article").filter({ hasText: "CLIP 01" });
  await expect
    .poll(() => card.locator("canvas").evaluate(isPicture))
    .toBe(true);
  // The cover is written a moment after the first picture is ready.
  await expect.poll(() => page.evaluate(countCovers)).toBe(1);
  await page.getByRole("button", { name: "Back to projects" }).click();
  const project = page.locator(".project-card");
  await expect
    .poll(() => project.locator("canvas").evaluate(isPicture))
    .toBe(true);

  await project.getByRole("button", { name: "Delete test-video" }).click();
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(project).toHaveCount(0);
  await expect.poll(() => page.evaluate(countCovers)).toBe(0);
});

test("phones keep the picture in sight while styling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  await sections.getByRole("button", { name: "Style" }).click();
  await page.getByLabel("Clip title", { exact: true }).scrollIntoViewIfNeeded();
  const canvas = page.locator(".preview-canvas");
  await expect(canvas).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeInViewport();
  // Small enough to leave most of the screen to the controls.
  expect((await canvas.boundingBox())!.height).toBeLessThan(844 * 0.33);
  await sections.getByRole("button", { name: "Preview" }).click();
  expect((await canvas.boundingBox())!.height).toBeGreaterThan(844 * 0.4);
});
