import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { MAX_CROP_KEYFRAMES } from "../src/lib/crop-motion";
import { createProject, type Project } from "../src/lib/types";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

async function backup(page: Page): Promise<Project> {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(
    await fs.readFile((await (await downloaded).path())!, "utf8"),
  );
}

test("a restored precise focus point can be edited when there is no room for more", async ({
  page,
}) => {
  const preciseTime = 1.234567;
  const points = Array.from({ length: MAX_CROP_KEYFRAMES }, (_, index) => ({
    time: index === 41 ? preciseTime : index * 0.03,
    x: 50,
    y: 50,
  }));
  const project: Project = {
    ...createProject(
      "Precise focus at capacity",
      60,
      "test-video.mp4",
      320,
      180,
    ),
    demo: false,
    cropKeyframes: points,
  };
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "precise-focus.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  const list = page.getByRole("list", { name: "Focus points", exact: true });
  // Only what is around the playhead is listed.
  await expect(list.getByRole("listitem")).toHaveCount(100);
  await expect(page.getByText("Showing 100 of 2000 changes")).toBeVisible();

  // A new time really is blocked at the cap; jumping to an existing precise
  // point must release that guard instead of treating its rounded label as new.
  await page.getByLabel("Video playhead", { exact: true }).fill("1.1");
  const focus = page.getByLabel("Horizontal focus", { exact: true });
  await expect(focus).toBeDisabled();
  const point = list.getByRole("button", {
    name: "Jump to focus point at 00:01.235",
    exact: true,
  });
  await point.click();
  await expect(point).toHaveAttribute("aria-current", "true");
  await expect(focus).toBeEnabled();
  await focus.fill("73");

  const saved = await backup(page);
  expect(saved.cropKeyframes).toHaveLength(MAX_CROP_KEYFRAMES);
  expect(saved.cropKeyframes).toEqual(
    points.map((entry) =>
      entry.time === preciseTime ? { ...entry, x: 73 } : entry,
    ),
  );
  expect(
    saved.cropKeyframes?.find((entry) => entry.time === preciseTime),
  ).toEqual({
    time: preciseTime,
    x: 73,
    y: 50,
  });
  expect(saved.cropKeyframes?.some((entry) => entry.time === 1.235)).toBe(
    false,
  );
});

type FrameHarness = Window & {
  __holdFocusFrames: boolean;
  __heldFocusFrames: number;
};

test("a focus point added after native playback pauses uses the paused media time", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = window as unknown as FrameHarness;
    state.__holdFocusFrames = false;
    state.__heldFocusFrames = 0;
    const nativeFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      nativeFrame((timestamp) => {
        if (state.__holdFocusFrames) {
          // Native media playback continues while the app's frame-driven UI
          // clock is stale. Play/pause and currentTime remain browser-native.
          state.__heldFocusFrames++;
          return;
        }
        callback(timestamp);
      });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await expect(page.getByLabel("Video playhead", { exact: true })).toHaveValue(
    "0",
  );
  // Stop UI clock updates before starting playback so the old pause handler
  // deterministically retains time=0 instead of occasionally catching a tick.
  await page.evaluate(() => {
    (window as unknown as FrameHarness).__holdFocusFrames = true;
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.locator(".source-video").evaluate((element) => {
        const video = element as HTMLVideoElement;
        return !video.paused && video.currentTime > 0.3;
      }),
    )
    .toBe(true);
  const beforePause = await page.evaluate(() => ({
    mediaTime:
      document.querySelector<HTMLVideoElement>(".source-video")!.currentTime,
    uiTime: Number(
      document.querySelector<HTMLInputElement>(
        'input[aria-label="Video playhead"]',
      )!.value,
    ),
    heldFrames: (window as unknown as FrameHarness).__heldFocusFrames,
  }));
  expect(beforePause.heldFrames).toBeGreaterThan(0);
  expect(beforePause.mediaTime - beforePause.uiTime).toBeGreaterThan(0.2);

  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const pausedTime = await page.locator(".source-video").evaluate((element) => {
    const video = element as HTMLVideoElement;
    if (!video.paused) throw new Error("Native media was not paused");
    return video.currentTime;
  });
  await page.evaluate(() => {
    (window as unknown as FrameHarness).__holdFocusFrames = false;
  });
  await page
    .getByRole("button", { name: "Add focus point", exact: true })
    .click();
  const saved = await backup(page);
  expect(saved.cropKeyframes).toHaveLength(1);
  const pointTime = saved.cropKeyframes![0].time;
  expect(pointTime).toBeGreaterThan(beforePause.uiTime + 0.2);
  expect(Math.abs(pointTime - pausedTime)).toBeLessThanOrEqual(0.001);
});
