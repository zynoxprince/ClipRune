import path from "node:path";
import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { keepsWhatIsHeard } from "./helpers/kept-sound";
import { fromMenu } from "./helpers/menu";
import { haveCores } from "./helpers/cores";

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
  await fromMenu(page, "Find and replace", "More for captions");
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

for (const [device, width, height] of [
  ["a small phone", 320, 640],
  ["a phone", 360, 740],
  ["an upright tablet", 768, 1024],
] as const)
  test(`the whole editor fits on ${device}`, async ({ page }) => {
    // The timeline has the most to say for as long as it listens.
    await keepsWhatIsHeard(page);
    await haveCores(page, 2);
    await page.setViewportSize({ width, height });
    await importVideo(page);
    const open = async (section: string | RegExp) => {
      if (width > 760) return;
      await page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name: section })
        .click();
    };
    await open(/^Clips/);
    await page.getByRole("button", { name: "Clips 0", exact: true }).click();
    await page.getByRole("button", { name: "Create a clip manually" }).click();
    await open("Preview");
    await page.getByRole("button", { name: "Show audio waveform" }).click();
    await expect(page.getByText(/^Reading audio/)).toBeVisible();

    const beyond = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
    expect(await beyond()).toBeLessThanOrEqual(0);
    const timeline = page.getByRole("region", { name: "Timeline" });
    for (const name of [/^Split/, /^Reading audio/, /^(Fit|Whole)/]) {
      const box = await timeline
        .getByRole("button", { name })
        .filter({ visible: true })
        .boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    const name = await page.getByLabel("Project name").boundingBox();
    expect(name!.width).toBeGreaterThan(130);

    const tools = page.getByRole("group", { name: "Clip tools" });
    await open("Style");
    for (const tool of await tools.getByRole("button").all()) {
      await tool.click();
      expect(await beyond()).toBeLessThanOrEqual(0);
    }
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

test("whoever chooses no file after all is still where they were", async ({
  page,
}) => {
  await importVideo(page);
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByRole("button", { name: "Add transcript" }).first().click();
  const dialog = page.getByRole("dialog");
  const text = page.getByLabel("Or paste a transcript");
  await text.fill("What was said");
  // Browsers tell the field that there are no files, and that is all.
  await page
    .getByLabel("Import subtitle file")
    .evaluate((input) =>
      input.dispatchEvent(new Event("cancel", { bubbles: true })),
    );
  await expect(dialog).toBeVisible();
  await expect(text).toHaveValue("What was said");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("phones keep the picture in sight while styling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  await sections.getByRole("button", { name: "Style" }).click();
  // The last thing of a long tool.
  await page
    .getByRole("button", { name: "Save this style for other videos" })
    .scrollIntoViewIfNeeded();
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

test("each section keeps its own place on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  const show = (name: string) =>
    sections.getByRole("button", { name, exact: true }).click();
  const place = () => page.evaluate(() => Math.round(scrollY));
  const scroll = async (to: number) => {
    await page.evaluate((to) => scrollTo(0, to), to);
    await expect.poll(place).toBe(to);
  };
  await show("Style");
  await scroll(300);
  await show("Clips");
  expect(await place()).toBe(0);
  await scroll(40);
  await show("Style");
  expect(await place()).toBe(300);
  await show("Clips");
  expect(await place()).toBe(40);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(sections).toHaveCount(0);
  expect(await place()).toBe(0);
});

test("an offer to take something back waits for whoever wants it", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const duplicate = page.getByRole("button", { name: /^Duplicate/ }).first();
  const clips = page.locator(".toast");
  const remove = async () => {
    await duplicate.click();
    await page.keyboard.press("Delete");
    await expect(clips).toContainText("Bring it back");
  };
  // Nobody wants it.
  await remove();
  await page.clock.runFor(8_000);
  await expect(clips).toBeVisible();
  await page.clock.runFor(5_000);
  await expect(clips).toHaveCount(0);
  // A dialog lies on top of it, and then somebody points at it.
  await remove();
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toBeVisible();
  await page.clock.runFor(60_000);
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(clips).toBeVisible();
  await clips.hover();
  await page.clock.runFor(60_000);
  await expect(clips).toBeVisible();
  await page.mouse.move(5, 400);
  await page.clock.runFor(13_000);
  await expect(clips).toHaveCount(0);
});

test("a message does not go with the time of the one before", async ({
  page,
}) => {
  // A timer can be over in the very moment before it is stopped.
  await page.addInitScript(() => {
    const { setTimeout } = window;
    const over: (() => void)[] = [];
    Object.assign(window, { over });
    window.setTimeout = ((happen: () => void, time?: number) =>
      time === 12_000
        ? over.push(happen) && -1
        : setTimeout(happen, time)) as typeof window.setTimeout;
  });
  const timeIsOver = (message: number) =>
    page.evaluate(
      (message) =>
        (window as unknown as { over: (() => void)[] }).over[message](),
      message,
    );
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const message = page.locator(".toast");
  for (let removed = 0; removed < 2; removed++) {
    await page
      .getByRole("button", { name: /^Duplicate/ })
      .first()
      .click();
    await expect(message).toHaveCount(0);
    await page.keyboard.press("Delete");
    await expect(message).toContainText("Bring it back");
  }
  await timeIsOver(0);
  await page.waitForTimeout(100);
  await expect(message).toContainText("Bring it back");
  await timeIsOver(1);
  await expect(message).toHaveCount(0);
});
