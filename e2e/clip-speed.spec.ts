import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { createProject, type Project } from "../src/lib/types";
import { decodeSound } from "./helpers/decoded-sound";
import { newProject, unfold } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const tool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name })
    .click();
const speeds = (page: Page) => page.getByRole("group", { name: "Clip speed" });

/** Its tone changes from 440 to 880 Hz at 4 s, and to 1320 Hz at 8 s. */
async function open(page: Page) {
  const project: Project = {
    ...createProject("Speed", 12, "three-tone-video.mp4", 320, 180),
    clips: [
      { id: "one", title: "First", start: 1, end: 10 },
      { id: "two", title: "Second", start: 2, end: 6 },
    ],
    cues: [{ id: "cue", start: 4, end: 7, text: "Higher now" }],
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Speed");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(
      path.join(process.cwd(), "e2e/fixtures/three-tone-video.mp4"),
    );
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /CLIP 01/ }).click();
}
async function exported(page: Page, method?: string) {
  await button(page, "Export clip").click();
  await page.getByLabel("Video format").selectOption("webm");
  if (method) {
    await unfold(page, "If something looks wrong");
    await page.getByLabel("Export method").selectOption(method);
  }
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  return (await (await download).path())!;
}
const framesIn = (file: string) =>
  Number(
    execFileSync("ffprobe", [
      ...["-v", "error", "-count_frames", "-select_streams", "v:0"],
      ...["-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file],
    ]).toString(),
  );

test("a faster clip takes less time, and nothing in it sounds higher", async ({
  page,
}) => {
  await open(page);
  await tool(page, "Tighten");
  await speeds(page).getByRole("button", { name: "1.5×" }).click();
  await expect(
    speeds(page).getByRole("button", { name: "1.5×" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("9.0 s play in 6.0 s.")).toBeVisible();
  await expect(page.getByRole("button", { name: /CLIP 01/ })).toContainText(
    "6s · 1.5×",
  );

  // The preview plays it like the export will.
  const video = page.locator(".source-video");
  const took = video.evaluate(
    (element: HTMLVideoElement) =>
      new Promise<{ seconds: number; rate: number }>((resolve) => {
        let began = 0;
        element.addEventListener("playing", () => {
          began ||= performance.now();
        });
        element.addEventListener("pause", () =>
          resolve({
            seconds: (performance.now() - began) / 1000,
            rate: element.playbackRate,
          }),
        );
      }),
  );
  await button(page, "Play").click();
  const { seconds, rate } = await took;
  expect(rate).toBe(1.5);
  expect(seconds).toBeGreaterThan(5.5);
  expect(seconds).toBeLessThan(8);

  const file = await exported(page);
  const subtitles = page.waitForEvent("download");
  await button(page, "SRT captions").click();
  expect(
    await fs.readFile((await (await subtitles).path())!, "utf8"),
  ).toContain("00:00:02,000 --> 00:00:04,000\nHigher now");
  expect(framesIn(file)).toBe(180);
  const sound = decodeSound(file);
  expect(Math.abs(sound.seconds - 6)).toBeLessThan(0.05);
  const parts = [
    [440, 0.1, 1.95],
    [880, 2.05, 4.6],
    [1320, 4.75, 5.9],
  ];
  for (const [frequency, from, to] of parts) {
    // Pieces that are put together shift a tone, so look at a short while.
    for (let at = from; at + 0.05 <= to; at += 0.15) {
      expect(sound.level(frequency, at, at + 0.05)).toBeGreaterThan(-20);
      expect(sound.level(frequency * 1.5, at, at + 0.05)).toBeLessThan(-38);
    }
  }
});

test("a slower clip can be recorded as well", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await tool(page, "Tighten");
  await page.getByLabel("Exact speed").fill("0.8");
  await expect(page.getByText("4.0 s play in 5.0 s.")).toBeVisible();
  const file = await exported(page, "capture");
  const sound = decodeSound(file);
  expect(Math.abs(sound.seconds - 5)).toBeLessThan(0.2);
  expect(sound.level(440, 1, 1.05)).toBeGreaterThan(-24);
  expect(sound.level(352, 1, 1.05)).toBeLessThan(sound.level(440, 1, 1.05) - 6);
  expect(sound.level(880, 3.5, 3.55)).toBeGreaterThan(-24);
});

test("one speed for every clip, from the command menu and back", async ({
  page,
}) => {
  await open(page);
  const cards = page.getByRole("button", { name: /CLIP 0\d/ });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("1.25");
  await page.keyboard.press("Enter");
  await expect(cards.nth(0)).toContainText("7s · 1.25×");
  await expect(cards.nth(1)).not.toContainText("×");
  await expect(
    page.getByRole("region", { name: "Timeline" }).getByText("· 1.25×"),
  ).toBeVisible();

  await button(page, "Use this speed for all clips").click();
  await expect(page.locator(".toast")).toContainText(
    "Every clip plays at 1.25× speed now.",
  );
  await expect(cards.nth(1)).toContainText("3s · 1.25×");
  await expect(button(page, "Use this speed for all clips")).toHaveCount(0);
  await button(page, "Undo").click();
  await expect(cards.nth(1)).not.toContainText("×");
  await expect(cards.nth(0)).toContainText("7s · 1.25×");
  await speeds(page).getByRole("button", { name: "1×", exact: true }).click();
  await expect(cards.nth(0)).toContainText(/9s$/);
});
