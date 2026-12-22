import AxeBuilder from "@axe-core/playwright";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";

const fixture = (name: string) =>
  path.join(process.cwd(), "e2e/fixtures", name);
/** A 440 Hz "voice" that rests from 2 to 5 seconds. */
const VIDEO = fixture("tone-with-break.mp4");
const VOICE = 440;
/** Music at 2,500 Hz, audible after half a second. */
const MUSIC = fixture("music.wav");
const TUNE = 2500;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Sound" })
    .click();
const addMusic = async (page: Page) => {
  await page.getByLabel("Music file").setInputFiles(MUSIC);
  await expect(page.getByLabel("Music volume")).toBeVisible();
};

async function openProject(page: Page, changes: Partial<Project> = {}) {
  const project: Project = {
    ...createProject("Sound", 12, "tone-with-break.mp4", 320, 180),
    clips: [
      { id: "one", title: "First", start: 0, end: 6, score: 0, reason: "" },
      { id: "two", title: "Second", start: 5, end: 11, score: 0, reason: "" },
    ],
    ...changes,
  };
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "sound.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Sound");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(VIDEO);
  await openTool(page);
}
async function exportVideo(page: Page, options: Record<string, string> = {}) {
  await button(page, "Export clip").click();
  for (const [label, value] of Object.entries(options))
    await page.getByLabel(label).selectOption(value);
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  await button(page, "Close dialog").click();
  return file;
}

/** What is heard in a file: two channels at 48 kHz. */
function decode(file: string) {
  const { buffer, byteOffset, length } = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-f", "f32le", "-ac", "2", "-ar", "48000", "-"],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const samples = new Float32Array(
    buffer.slice(byteOffset, byteOffset + length),
  );
  return {
    seconds: samples.length / 2 / 48_000,
    /** How loud one pitch is on one side for a while, in decibels. */
    level(frequency: number, from: number, to: number, side = 0) {
      let [sine, cosine] = [0, 0];
      const [first, last] = [from * 48_000, to * 48_000];
      for (let at = first; at < last; at++) {
        const angle = (2 * Math.PI * frequency * at) / 48_000;
        sine += samples[2 * at + side] * Math.sin(angle);
        cosine += samples[2 * at + side] * Math.cos(angle);
      }
      return 20 * Math.log10((2 * Math.hypot(sine, cosine)) / (last - first));
    },
  };
}
/** The way people hear it: mono sound comes out of both speakers. */
const loudness = (file: string) =>
  Number(
    /I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(
      spawnSync(
        "ffmpeg",
        ["-i", file, "-af", "ebur128=dualmono=true", "-f", "null", "-"],
        { encoding: "utf8" },
      ).stderr,
    )?.[1],
  );

/** Lets a test measure what comes out of the speakers. */
async function tapSpeakers(page: Page) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (
      this: AudioNode,
      ...to: unknown[]
    ) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
      if (to[0] instanceof AudioDestinationNode) {
        const ear = this.context.createAnalyser();
        ear.fftSize = 4096;
        ear.smoothingTimeConstant = 0;
        connect.call(this, ear);
        Object.assign(window, { __ear: ear });
      }
      return connect.apply(this, to);
    } as typeof AudioNode.prototype.connect;
  });
  /** How loud a pitch is right now, in decibels; very low without a mix. */
  return (frequency: number) =>
    page.evaluate((frequency) => {
      const { __ear: ear } = window as unknown as { __ear?: AnalyserNode };
      if (!ear) return -200;
      const levels = new Float32Array(ear.frequencyBinCount);
      ear.getFloatFrequencyData(levels);
      const bin = Math.round(
        (frequency / ear.context.sampleRate) * ear.fftSize,
      );
      return Math.max(-200, ...levels.slice(bin - 1, bin + 2));
    }, frequency);
}

test("even loudness and music that makes room reach the exported video", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page);
  const plain = decode(await exportVideo(page, { "Video format": "webm" }));
  expect(plain.level(TUNE, 3.5, 4.4)).toBeLessThan(-60);

  await page.getByLabel("Even out loudness").check();
  await expect(page.getByText(/^Makes this clip \d+ dB quieter/)).toBeVisible();
  const evened = await exportVideo(page, { "Video format": "webm" });
  expect(loudness(evened)).toBeGreaterThan(-15);
  expect(loudness(evened)).toBeLessThan(-13);

  await addMusic(page);
  await page.getByLabel("Fade out").fill("1");
  const file = await exportVideo(page, { "Video format": "webm" });
  const mixed = decode(file);
  expect(mixed.seconds).toBeCloseTo(6, 1);
  // Full level in the pause, and 70% quieter while somebody speaks.
  const [pause, speech] = [
    mixed.level(TUNE, 3.5, 4.4),
    mixed.level(TUNE, 0.8, 1.8),
  ];
  expect(pause - speech).toBeGreaterThan(8.5);
  expect(pause - speech).toBeLessThan(12);
  expect(mixed.level(VOICE, 0.8, 1.8)).toBeGreaterThan(speech + 15);
  // Music starts where the file gets audible, and the end fades away.
  expect(mixed.level(TUNE, 0.1, 0.3)).toBeGreaterThan(speech - 3);
  expect(mixed.level(VOICE, 5.8, 5.95)).toBeLessThan(
    mixed.level(VOICE, 5.05, 5.2) - 9,
  );

  // Real-time recording takes the same decisions.
  const recorded = decode(
    await exportVideo(page, {
      "Video format": "webm",
      "Export method": "capture",
    }),
  );
  for (const [frequency, from, to] of [
    [TUNE, 3.5, 4.4],
    [TUNE, 0.8, 1.8],
    [VOICE, 0.8, 1.8],
  ] as const) {
    const difference =
      recorded.level(frequency, from, to) - mixed.level(frequency, from, to);
    expect(Math.abs(difference)).toBeLessThan(2);
  }
});

test("the preview plays the mix, and mute silences all of it", async ({
  page,
}) => {
  const heard = await tapSpeakers(page);
  await openProject(page);
  await addMusic(page);
  await button(page, "Repeat").click();
  await button(page, "Play").click();
  await expect.poll(() => heard(TUNE)).toBeGreaterThan(-60);
  await expect.poll(() => heard(VOICE)).toBeGreaterThan(-60);
  await button(page, "Mute").click();
  await expect.poll(() => heard(TUNE)).toBeLessThan(-120);
  expect(await heard(VOICE)).toBeLessThan(-120);
  await button(page, "Mute").click();
  await expect.poll(() => heard(TUNE)).toBeGreaterThan(-60);

  // Another choice is heard right away, without starting over.
  await page.getByLabel("Music track").selectOption("No music");
  await expect.poll(() => heard(TUNE)).toBeLessThan(-90);
  await expect(button(page, "Pause")).toBeVisible();
  await page.getByLabel("Music track").selectOption("music");
  await expect.poll(() => heard(TUNE)).toBeGreaterThan(-60);
  await button(page, "Pause").click();
  await expect.poll(() => heard(TUNE)).toBeLessThan(-90);
});

test("one clip can sound different, and says when its music is gone", async ({
  page,
}) => {
  await openProject(page);
  await addMusic(page);
  await button(page, "This clip").click();
  await page.getByLabel("Music track").selectOption("No music");
  await expect(page.getByLabel("Music volume")).toHaveCount(0);
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(page.getByLabel("Music track")).toHaveValue(/.+/);
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await button(page, "Use the project's sound for this clip").click();
  await expect(page.getByLabel("Music volume")).toBeVisible();

  await button(page, "Device storage").first().click();
  const library = page.getByRole("region", { name: "Your music" });
  await library.getByRole("button", { name: "Remove music" }).click();
  await library.getByRole("button", { name: "Remove it" }).click();
  await expect(library).toHaveCount(0);
  await button(page, "Close dialog").click();
  await expect(page.getByText("“music” is not on this device.")).toBeVisible();

  // An export never leaves music out without a word.
  await button(page, "Export clip").click();
  await button(page, "Export video").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "“music” is not on this device.",
  );
  await button(page, "Close dialog").click();

  await page.getByLabel("Music file").setInputFiles(MUSIC);
  await expect(page.getByLabel("Music volume")).toBeVisible();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(page.getByLabel("Music volume")).toBeVisible();
});

test("music dropped on the sample is heard in its export", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(page.getByText("Animated sample · no audio")).toBeVisible();
  await page.getByLabel("Clip start seconds").fill("11");
  await page.getByLabel("Clip end seconds").fill("14");
  const drop = async (name: string, content: Buffer) => {
    const files = await page.evaluateHandle(
      ({ name, content }) => {
        const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], name));
        return transfer;
      },
      { name, content: content.toString("base64") },
    );
    await page.dispatchEvent("body", "drop", { dataTransfer: files });
  };
  await drop("broken.mp3", Buffer.from("This is not music."));
  await expect(page.locator(".toast")).toContainText(
    "This browser cannot read this file as music.",
  );
  await drop("Evening walk.wav", readFileSync(MUSIC));
  await expect(page.locator(".toast")).toContainText(
    "“Evening walk” plays under every clip.",
  );
  await expect(page.getByText("Animated sample · no audio")).toHaveCount(0);
  const mixed = decode(await exportVideo(page, { "Video format": "webm" }));
  expect(mixed.seconds).toBeCloseTo(3, 0);
  expect(mixed.level(TUNE, 1, 2)).toBeGreaterThan(-60);

  await button(page, "Undo").click();
  await expect(page.getByText("Animated sample · no audio")).toBeVisible();
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`the sound tool fits ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a sample" }).click();
    if (viewport.width < 760) await button(page, "Style").click();
    await openTool(page);
    await addMusic(page);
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
    if (viewport.width < 760) return;
    // Every tool is in reach without scrolling.
    const rail = page.getByRole("group", { name: "Clip tools" });
    expect(
      await rail.evaluate((rail) => rail.scrollHeight - rail.clientHeight),
    ).toBeLessThanOrEqual(0);
  });
