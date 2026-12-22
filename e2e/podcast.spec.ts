import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { decodeSound } from "./helpers/decoded-sound";

const VIDEO = "e2e/fixtures/test-video.mp4";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const projectName = (page: Page) => page.getByLabel("Project name");
const seek = (page: Page, seconds: number) =>
  page.getByLabel("Video playhead").fill(String(seconds));

const ffmpeg = (...parts: string[]) =>
  execFileSync("ffmpeg", ["-v", "error", ...parts], {
    maxBuffer: 64 * 1024 * 1024,
  });
/** Four seconds of one note, four of silence, and four of a higher note. */
const NOTES =
  "aevalsrc=0.3*(lt(t\\,4)*sin(880*PI*t)+gte(t\\,8)*sin(1760*PI*t)):s=44100:d=12";
/**
 * A podcast as they are published, with a title and a red cover. Its bit rate
 * varies and nothing in it says so, which makes browsers miss their places.
 */
function podcast() {
  const cover = test.info().outputPath("cover.png");
  ffmpeg(
    ...["-f", "lavfi", "-i", "color=0xe00000:s=640x640"],
    ...["-frames:v", "1", "-y", cover],
  );
  const file = test.info().outputPath("episode-12.mp3");
  ffmpeg(
    ...["-f", "lavfi", "-i", NOTES, "-i", cover, "-map", "0", "-map", "1"],
    ...["-c:a", "libmp3lame", "-q:a", "5", "-write_xing", "0"],
    ...["-c:v", "copy", "-disposition:v", "attached_pic"],
    ...["-id3v2_version", "3", "-metadata", "title=Night people"],
    ...["-metadata:s:v", "comment=Cover (front)", "-y", file],
  );
  return file;
}

async function importFile(page: Page, file: string) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(file);
}

/** The accent color of new projects, which the wave has as well. */
const isAccent = ([r, g, b]: number[]) =>
  r > 170 && g > 200 && b < 170 && g - b > 60;
const isRed = ([r, g, b]: number[]) => r > 190 && g < 60 && b < 60;
/** Which share of a picture has a color. */
function share(
  pixels: ArrayLike<number>,
  step: number,
  is: (color: number[]) => boolean,
) {
  let count = 0;
  for (let at = 0; at < pixels.length; at += step)
    if (is([pixels[at], pixels[at + 1], pixels[at + 2]])) count++;
  return count / (pixels.length / step);
}
async function inPreview(
  page: Page,
  is: (color: number[]) => boolean,
  /** From which share of the width to which. */
  [from, to] = [0, 1],
) {
  const pixels = await page.locator(".preview-canvas").evaluate(
    (canvas: HTMLCanvasElement, [from, to]) => {
      const [left, right] = [from, to].map((at) =>
        Math.round(at * canvas.width),
      );
      const { data } = canvas
        .getContext("2d")!
        .getImageData(left, 0, right - left, canvas.height);
      return [...data.filter((_, index) => Math.floor(index / 4) % 5 === 0)];
    },
    [from, to],
  );
  return share(pixels, 4, is);
}

test("a podcast becomes a video with its cover and a wave that moves with it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await importFile(page, podcast());
  await expect(projectName(page)).toHaveValue("Night people");
  await expect(page.locator(".audio-peaks")).toBeVisible();
  // The whole cover is on a card, on top of something darker.
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);
  expect(await inPreview(page, isRed)).toBeLessThan(0.4);

  // There is a wave where there is sound, and hardly any in between.
  const wave = () => inPreview(page, isAccent);
  await seek(page, 2);
  await expect.poll(wave).toBeGreaterThan(0.015);
  await seek(page, 6);
  await expect.poll(wave).toBeLessThan(0.006);

  // It is there after a visit elsewhere, without choosing the file again.
  await page.reload();
  await expect(projectName(page)).toHaveValue("Night people");
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);
  await expect(page.locator(".missing-media")).toHaveCount(0);

  await page.getByRole("button", { name: /^Clips/ }).click();
  await button(page, "Or use all of it as one clip").click();
  await page.getByLabel("Clip start seconds").fill("2");
  await page.getByLabel("Clip start seconds").press("Enter");
  await button(page, "Export clip").click();
  await page.getByLabel("Video format").selectOption("webm");
  const downloading = page.waitForEvent("download", { timeout: 90_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;

  const { streams, format } = JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
      { encoding: "utf8" },
    ),
  );
  expect(streams[0]).toMatchObject({ width: 720, height: 1280 });
  expect(streams[1]).toMatchObject({
    codec_name: "opus",
    sample_rate: "48000",
  });
  // MP3 encoders add a few hundredths of a second.
  expect(Math.abs(Number(format.duration) - 10)).toBeLessThan(0.12);
  // Every moment is where it was in the original, two seconds earlier.
  const sound = decodeSound(file);
  expect(sound.level(440, 0.2, 1.8)).toBeGreaterThan(-20);
  expect(sound.level(440, 2.2, 5.8)).toBeLessThan(-60);
  expect(sound.level(880, 2.2, 5.8)).toBeLessThan(-60);
  expect(sound.level(880, 6.2, 9.8)).toBeGreaterThan(-20);
  // And the picture moves with it.
  const [width, height] = [180, 320];
  const frames = ffmpeg(
    ...["-i", file, "-vf", `fps=2,scale=${width}:${height}`],
    ...["-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  );
  const waveAt = (seconds: number) => {
    const size = width * height * 3;
    const first = seconds * 2 * size;
    return share(frames.subarray(first, first + size), 3, isAccent);
  };
  for (const loud of [1, 7, 9]) expect(waveAt(loud)).toBeGreaterThan(0.012);
  for (const quiet of [3, 4, 5]) expect(waveAt(quiet)).toBeLessThan(0.006);
  const start = frames.subarray(0, width * height * 3);
  expect(share(start, 3, isRed)).toBeGreaterThan(0.2);
});

test("cover art, the card and the wave can be changed, and changed back", async ({
  page,
}) => {
  await importFile(page, podcast());
  await expect(projectName(page)).toHaveValue("Night people");
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);
  await openTool(page, "Layout");
  await expect(button(page, "Card")).toHaveAttribute("aria-pressed", "true");
  // Nobody can be followed on a picture, and it has no second half.
  for (const name of ["Split screen", "Suggest face framing"])
    await expect(button(page, name)).toHaveCount(0);
  await expect(page.getByText("Add focus point")).toHaveCount(0);

  // Another cover, which is wide, and then none at all.
  const isBlue = ([r, g, b]: number[]) => b > 190 && r < 60 && g < 60;
  await page.getByLabel("Cover art file").setInputFiles({
    name: "cover.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#0000e0"/></svg>',
    ),
  });
  await expect.poll(() => inPreview(page, isBlue)).toBeGreaterThan(0.1);
  await expect.poll(() => inPreview(page, isRed)).toBeLessThan(0.01);
  await button(page, "Remove").click();
  await expect.poll(() => inPreview(page, isBlue)).toBeLessThan(0.01);
  await expect(page.getByText(/shows the name of this project/)).toBeVisible();
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);

  // What was grabbed on the picture stays under the pointer.
  const frame = (await page.locator(".preview-canvas").boundingBox())!;
  const drag = async (y: number, by: number) => {
    const x = frame.x + frame.width / 2;
    await page.mouse.move(x, frame.y + y);
    await page.mouse.down();
    await page.mouse.move(x, frame.y + y + by, { steps: 4 });
    await page.mouse.up();
  };
  const position = page.getByLabel("Card position");
  const before = Number(await position.inputValue());
  await drag((frame.height * before) / 100, frame.height * 0.1);
  await expect
    .poll(async () => Number(await position.inputValue()))
    .toBeCloseTo(before + 10, -0.5);
  await button(page, "Undo").click();
  await expect(position).toHaveValue(String(before));

  await openTool(page, "Effects");
  const styles = page.getByRole("group", { name: "Sound wave" });
  await expect(styles.getByRole("button", { name: "Bars" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const handle = page.getByTitle(/^Sound wave: drag/);
  const place = (await handle.boundingBox())!;
  const wavePosition = page.getByLabel("Wave position");
  const usual = Number(await wavePosition.inputValue());
  await drag(place.y + place.height / 2 - frame.y, frame.height * 0.15);
  await expect
    .poll(async () => Number(await wavePosition.inputValue()))
    .toBeCloseTo(usual + 15, -0.5);
  await seek(page, 2);
  for (const name of ["Memo", "Ribbon", "Blocks"]) {
    await styles.getByRole("button", { name }).click();
    await expect
      .poll(() => inPreview(page, isAccent), { message: name })
      .toBeGreaterThan(0.006);
  }
  await page.getByLabel("Wave color").fill("#0000ff");
  await expect.poll(() => inPreview(page, isAccent)).toBeLessThan(0.001);
  await button(page, "Use the accent color").click();
  await expect.poll(() => inPreview(page, isAccent)).toBeGreaterThan(0.006);

  // Everything finds a place by itself again, and in a wide video another one.
  await button(page, "Place it automatically").click();
  await expect(wavePosition).toHaveValue(String(usual));
  await expect(button(page, "Place it automatically")).toHaveCount(0);
  await openTool(page, "Layout");
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  const left: [number, number] = [0, 0.5];
  const right: [number, number] = [0.5, 1];
  await expect.poll(() => inPreview(page, isRed, left)).toBeGreaterThan(0.4);
  await expect
    .poll(() => inPreview(page, isAccent, right))
    .toBeGreaterThan(0.01);
  expect(await inPreview(page, isRed, right)).toBeLessThan(0.01);
  expect(await inPreview(page, isAccent, left)).toBeLessThan(0.001);

  await openTool(page, "Effects");
  await styles.getByRole("button", { name: "Off" }).click();
  await expect(handle).toHaveCount(0);
  await expect(wavePosition).toHaveCount(0);
});

test("a voice recording that does not say its length can be used", async ({
  page,
}) => {
  // Browsers and pipes write files before they know how long they will be.
  const recording = ffmpeg(
    ...["-f", "lavfi", "-i", "sine=frequency=440:duration=7"],
    ...["-c:a", "libopus", "-f", "webm", "-"],
  );
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles({
    name: "Voice note.webm",
    mimeType: "audio/webm",
    buffer: recording,
  });
  await expect(projectName(page)).toHaveValue("Voice note");
  await expect(page.locator(".audio-peaks")).toBeVisible();
  await page.getByRole("button", { name: /^Clips/ }).click();
  await button(page, "Or use all of it as one clip").click();
  const end = page.getByLabel("Clip end seconds");
  expect(Number(await end.inputValue())).toBeCloseTo(7, 1);
});

/** Lets a file go over the window, the way a person would. */
async function drop(page: Page, name: string, type: string, path: string) {
  const files = await page.evaluateHandle(
    ({ name, type, bytes }) => {
      const transfer = new DataTransfer();
      const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
      transfer.items.add(new File([data], name, { type }));
      return transfer;
    },
    { name, type, bytes: readFileSync(path).toString("base64") },
  );
  for (const event of ["dragenter", "dragover", "drop"])
    await page.dispatchEvent("body", event, { dataTransfer: files });
}

test("a dropped sound is a podcast at home, and music in an open project", async ({
  page,
}) => {
  const file = podcast();
  await page.goto("/");
  await expect(button(page, "Import a video")).toBeVisible();
  await drop(page, "episode-12.mp3", "audio/mpeg", file);
  await expect(projectName(page)).toHaveValue("Night people");
  await openTool(page, "Sound");
  await drop(page, "theme.mp3", "audio/mpeg", file);
  await expect(page.getByLabel("Music track")).toContainText("theme");
  await expect(projectName(page)).toHaveValue("Night people");
});

test("a project keeps its kind of source", async ({ page }) => {
  const file = podcast();
  await importFile(page, file);
  await expect(projectName(page)).toHaveValue("Night people");
  const saving = page.waitForEvent("download");
  await button(page, "Backup").click();
  const backup = (await (await saving).path())!;

  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "night.cliprune.json",
    mimeType: "application/json",
    buffer: readFileSync(backup),
  });
  await expect(projectName(page)).toHaveValue("Night people");
  // The cover is a part of the project, the sound is not.
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);
  const input = page.getByLabel("Reattach source recording", { exact: true });
  await input.setInputFiles(VIDEO);
  await expect(page.locator(".toast")).toContainText(
    "This project was made from a recording without video.",
  );
  await input.setInputFiles(file);
  await expect(page.locator(".toast")).toContainText("Recording attached.");
  await expect(page.locator(".missing-media")).toHaveCount(0);

  await importFile(page, VIDEO);
  await expect(projectName(page)).toHaveValue("test-video");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(file);
  await expect(page.locator(".toast")).toContainText(
    "There is no video in this file.",
  );
});

test("a podcast can be edited on a phone, in light and in dark", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await importFile(page, podcast());
  await expect(projectName(page)).toHaveValue("Night people");
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  await sections.getByRole("button", { name: "Preview" }).click();
  await expect.poll(() => inPreview(page, isRed)).toBeGreaterThan(0.2);
  await sections.getByRole("button", { name: "Style" }).click();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const name of ["Layout", "Effects"]) {
      await openTool(page, name);
      await expect(
        name === "Layout"
          ? page.getByLabel("Card position")
          : page.getByLabel("Wave position"),
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.getAnimations().length))
        .toBe(0);
      const { violations } = await new AxeBuilder({ page })
        .include(".editor")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(violations).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    }
  }
});
