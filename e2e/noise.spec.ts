import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";
import { decodeSound } from "./helpers/decoded-sound";
import { fakeFaceWorkers } from "./helpers/face-worker";
import { tapSpeakers } from "./helpers/speakers";
import { newProject, unfold } from "./helpers/menu";

/** Every 1.5 seconds: 0.5 seconds of rest, and then one of a "voice". */
const VOICE = 440;
/** Encoders let a word fade into the rest after it. */
const REST = [0.25, 0.42] as const;
const FIRST_REST = [0.05, 0.42] as const;
const WORD = [0.6, 1.4] as const;
const CLIP_START = 3;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const noise = (page: Page) =>
  page.getByRole("group", { name: "Background noise" });

/** A talk next to a loud fan. */
async function openTalk(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) {
  const source = testInfo.outputPath("fan.mp4");
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-f", "lavfi", "-i", "color=c=0x336699:size=320x180:rate=30"],
    ...["-f", "lavfi", "-i"],
    `aevalsrc=0.4*sin(2*PI*${VOICE}*t+3*sin(9*t))*gt(mod(t\\,1.5)\\,0.5):s=48000`,
    ...["-f", "lavfi", "-i"],
    "anoisesrc=color=pink:amplitude=0.08:seed=7:sample_rate=48000",
    ...["-filter_complex", "[1][2]amix=inputs=2:normalize=0[sound]"],
    ...["-map", "0:v", "-map", "[sound]", "-t", "15"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p"],
    ...["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", source],
  ]);
  const project: Project = {
    ...createProject("Fan", 15, "fan.mp4", 320, 180),
    clips: [
      { id: "one", title: "First", start: CLIP_START, end: 9 },
      { id: "two", title: "Second", start: 9, end: 15 },
    ],
    ...changes,
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "fan.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Fan");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(source);
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Sound" })
    .click();
}
async function exportSound(page: Page, options: Record<string, string> = {}) {
  await button(page, "Export clip").click();
  const settings = { "Video format": "webm", ...options };
  await unfold(page, "If something looks wrong");
  for (const [label, value] of Object.entries(settings))
    await page.getByLabel(label).selectOption(value);
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  await button(page, "Close dialog").click();
  const { seconds, power } = decodeSound(file);
  expect(seconds).toBeCloseTo(6, 0);
  // On a busy machine a recording can begin a moment late, and end too early.
  // The first word tells where everything is.
  const steps = Array.from({ length: 100 }, (_, step) => step / 100);
  const word = steps.find((time) => power(time, time + 0.01) > -20)!;
  expect(Math.abs(word - 0.5)).toBeLessThan(0.2);
  const heard = (start: number, [from, to]: readonly [number, number]) =>
    power(
      Math.max(0, start + from + word - 0.5),
      Math.min(seconds, start + to + word - 0.5),
    );
  /** What is on average heard in a part of every 1.5 seconds. */
  const average = (part: readonly [number, number]) =>
    [0, 1.5, 3, 4.5].reduce((sum, start) => sum + heard(start, part) / 4, 0);
  const voice = average(WORD);
  return {
    voice,
    /** How far the noise is below the voice: in all rests, and the first. */
    below: voice - average(REST),
    first: voice - heard(0, FIRST_REST),
  };
}

test("noise is gone from exports, from their first moment on", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await openTalk(page, testInfo);
  await expect(button(page, "Keep")).toHaveAttribute("aria-pressed", "true");
  const recorded = await exportSound(page);
  await button(page, "Reduce").click();
  await expect(page.getByText("The noise gets 12 dB quieter")).toBeVisible();
  const reduced = await exportSound(page);
  await noise(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("The noise gets 24 dB quieter")).toBeVisible();
  const removed = await exportSound(page);
  for (const { voice } of [reduced, removed])
    expect(Math.abs(voice - recorded.voice)).toBeLessThan(0.5);
  for (const part of ["below", "first"] as const) {
    expect(reduced[part] - recorded[part]).toBeGreaterThan(9);
    expect(reduced[part] - recorded[part]).toBeLessThan(14);
    expect(removed[part] - recorded[part]).toBeGreaterThan(17);
  }
  // A recording plays through the same filter.
  const played = await exportSound(page, { "Export method": "capture" });
  for (const part of ["below", "first"] as const)
    expect(played[part] - recorded[part]).toBeGreaterThan(17);
});

test("the preview is without noise too, for one clip or for all", async ({
  page,
}, testInfo) => {
  const heard = await tapSpeakers(page);
  /** A pitch that only the fan has, on average over a few looks. */
  const fan = async () => {
    let sum = 0;
    for (let look = 0; look < 8; look++) {
      sum += await heard(3000);
      await page.waitForTimeout(40);
    }
    return sum / 8;
  };
  await openTalk(page, testInfo);
  await button(page, "Repeat").click();
  await button(page, "Reduce").click();
  await button(page, "Play").click();
  await expect.poll(fan).toBeGreaterThan(-120);
  await button(page, "Keep").click();
  // Give the change time to be heard.
  await page.waitForTimeout(300);
  const before = await fan();
  await noise(page).getByRole("button", { name: "Remove" }).click();
  await expect.poll(fan).toBeLessThan(before - 15);
  await expect.poll(() => heard(VOICE)).toBeGreaterThan(-30);

  // One clip can keep its street, and the others stay as they were.
  await button(page, "This clip").click();
  await button(page, "Keep").click();
  await expect.poll(fan).toBeGreaterThan(before - 6);
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(
    noise(page).getByRole("button", { name: "Remove" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(button(page, "Keep")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Use the project's sound for this clip").click();
  await expect(
    noise(page).getByRole("button", { name: "Remove" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("polishing turns noise down that people would hear", async ({
  page,
}, testInfo) => {
  await fakeFaceWorkers(page);
  await openTalk(page, testInfo);
  await button(page, "Polish this clip").click();
  await expect(page.locator(".toast")).toContainText("turned the noise down");
  await expect(button(page, "Reduce")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Keep").click();
  await expect(
    page.getByText(/It is only 2\d dB quieter than the voices/),
  ).toBeVisible();
  // The command menu gets there as well.
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill("hiss");
  await page.keyboard.press("Enter");
  await expect(
    noise(page).getByRole("button", { name: "Remove" }),
  ).toHaveAttribute("aria-pressed", "true");
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`the choice fits ${device}`, async ({ page }, testInfo) => {
    await openTalk(page, testInfo);
    await page.setViewportSize(viewport);
    if (viewport.width < 760) await button(page, "Style").click();
    await noise(page).getByRole("button", { name: "Remove" }).click();
    await noise(page).scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page })
      .include(".inspector")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(violations).toEqual([]);
  });
