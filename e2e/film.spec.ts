import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";
import { showLate } from "./helpers/late-pictures";
import { newProject } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const film = (page: Page) => page.locator('canvas[class*="film"]');
/** The card at the pointer. */
const glance = (page: Page) => page.locator('[class*="glance"]');

/** Red for four seconds, then blue. */
const twoColors = () => {
  const file = test.info().outputPath("colors.mp4");
  const color = (name: string) => `color=${name}:s=640x360:r=30:d=4`;
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", color("red")],
    ...["-f", "lavfi", "-i", color("blue"), "-f", "lavfi"],
    ...["-i", "sine=frequency=440:sample_rate=48000:d=8"],
    ...["-filter_complex", "[0][1]concat=n=2:v=1:a=0[v]", "-map", "[v]"],
    ...["-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p"],
    ...["-c:a", "aac", file],
  ]);
  return file;
};

async function open(page: Page) {
  const project: Project = {
    ...createProject("Film", 8, "colors.mp4", 640, 360),
    cues: [{ id: "blue", start: 5, end: 7, text: "Now it is blue" }],
    clips: [{ id: "one", title: "Everything", start: 0, end: 8 }],
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Film");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(twoColors());
}

/** The colors at some places of a canvas, given as shares of its width. */
const colors = (canvas: ReturnType<Page["locator"]>, ...places: number[]) =>
  canvas.evaluate(
    (element: HTMLCanvasElement, places) =>
      places.map((place) => {
        const { width, height } = element;
        const at = Math.round(width * place);
        const { data } = element
          .getContext("2d")!
          .getImageData(at, height / 2, 2, 1);
        // One of two neighbors can be the gap between pictures.
        const [r, , b, alpha] = data.slice(data[3] < data[7] ? 4 : 0);
        // Whatever only stands in for a picture can be seen through.
        if (alpha < 255) return "missing";
        return r > 180 && b < 70 ? "red" : b > 180 && r < 70 ? "blue" : "other";
      }),
    places,
  );
const PLACES = [0.1, 0.3, 0.47, 0.54, 0.7, 0.92];
const HALVES = ["red", "red", "red", "blue", "blue", "blue"];

test("the timeline shows the video, and a closer look at the pointer", async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => colors(film(page), ...PLACES)).toEqual(HALVES);

  const box = (await film(page).boundingBox())!;
  const point = (share: number) =>
    page.mouse.move(box.x + box.width * share, box.y + box.height / 2);
  await expect(glance(page)).toHaveCount(0);
  await point(0.75);
  await expect(glance(page)).toHaveText("00:06.0Now it is blue");
  const picture = glance(page).locator("canvas");
  await expect.poll(() => colors(picture, 0.5)).toEqual(["blue"]);
  await point(0.25);
  await expect(glance(page)).toHaveText("00:02.0");
  await expect.poll(() => colors(picture, 0.5)).toEqual(["red"]);
  // Looking around has not moved anything.
  await expect(page.getByLabel("Video playhead")).toHaveValue("0");

  // Whoever drags the playhead sees the moment in the preview itself.
  await page.mouse.down();
  await point(0.5);
  await expect(glance(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByLabel("Video playhead")).toHaveValue("4");
  await point(0.6);
  await expect(glance(page)).toBeVisible();
  await page.mouse.move(box.x + 20, box.y - 300);
  await expect(glance(page)).toHaveCount(0);

  // Closer, the same pictures are in other places.
  await point(0.5);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -50);
  await page.keyboard.up("Control");
  await expect(button(page, "Whole video")).toBeVisible();
  await expect
    .poll(() => colors(film(page), 0.05, 0.47, 0.54, 0.95))
    .toEqual(["red", "red", "blue", "blue"]);

  // Low windows keep their height for the preview.
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(film(page)).toBeHidden();
});

test("each picture is that of its moment, also if it comes late", async ({
  page,
}) => {
  await showLate(page);
  await open(page);
  const seen = () => colors(film(page), ...PLACES);
  await expect.poll(async () => (await seen()).join()).not.toMatch(/missing/);
  // Nobody would ever replace a wrong one.
  expect(await seen()).toEqual(HALVES);
});

test("pictures wait while the video plays", async ({ page }) => {
  type ProbeWindow = { __reads: number };
  await page.addInitScript(() => {
    const probe = window as unknown as ProbeWindow;
    probe.__reads = 0;
    const prototype = HTMLMediaElement.prototype;
    const { get, set } = Object.getOwnPropertyDescriptor(
      prototype,
      "currentTime",
    )!;
    Object.defineProperty(prototype, "currentTime", {
      configurable: true,
      get,
      set(this: HTMLMediaElement, time: number) {
        // Everything but the preview reads in the background.
        if (!this.isConnected) probe.__reads++;
        set!.call(this, time);
      },
    });
  });
  const reads = () =>
    page.evaluate(() => (window as unknown as ProbeWindow).__reads);
  await open(page);
  await expect.poll(() => colors(film(page), ...PLACES)).toEqual(HALVES);
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  const before = await reads();
  expect(before).toBeGreaterThan(8);
  for (let i = 0; i < 2; i++) await button(page, "Zoom timeline in").click();
  await page.waitForTimeout(700);
  expect(await reads()).toBe(before);
  await button(page, "Pause").click();
  await expect.poll(reads).toBeGreaterThan(before);
  await expect
    .poll(async () => (await colors(film(page), ...PLACES)).join())
    .not.toContain("missing");
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("a touch moves the playhead and opens nothing", async ({ page }) => {
    await open(page);
    await expect
      .poll(() => colors(film(page), 0.3, 0.7))
      .toEqual(["red", "blue"]);
    const box = (await film(page).boundingBox())!;
    await page.touchscreen.tap(
      box.x + box.width * 0.75,
      box.y + box.height / 2,
    );
    await expect(page.getByLabel("Video playhead")).toHaveValue("6");
    await expect(glance(page)).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});
