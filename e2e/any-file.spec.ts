import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createProject } from "../src/lib/types";
import { withEdits } from "../tests/helpers/edits";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { dropFiles } from "./helpers/drop";
import { colors } from "./helpers/preview-colors";
import { saveVideo } from "./helpers/saved-video";
import { replaceSource } from "./helpers/stored-source";
import { newProject, unfold } from "./helpers/menu";
import { haveCores } from "./helpers/cores";

const SECONDS = 6;
/** What is heard in every film, in Hz. */
const TONE = 440;

const ffmpeg = (...parts: string[]) =>
  execFileSync("ffmpeg", ["-v", "error", "-y", ...parts], {
    maxBuffer: 64 * 1024 * 1024,
  });
/** What is seen in a file, without anything that says how it is stored. */
const picturesOf = (file: string) =>
  ffmpeg("-i", file, "-map", "0:v", "-f", "md5", "-").toString();
const factsOf = (file: string) =>
  JSON.parse(
    execFileSync("ffprobe", [
      ...["-v", "error", "-show_streams", "-show_format"],
      ...["-of", "json", file],
    ]).toString(),
  ) as {
    streams: {
      codec_name: string;
      codec_type: string;
      width?: number;
      height?: number;
      channels?: number;
      sample_rate?: string;
    }[];
    format: { duration: string };
  };

/** Every kind of file rounds in its own way, or begins a little later. */
const isAsLong = ({ duration }: { duration: string }, seconds = SECONDS) =>
  Math.abs(Number(duration) - seconds) < 0.15;

const SOUND = ["-f", "lavfi", "-i", `sine=${TONE}:r=48000:d=${SECONDS}`];
/** Red on the left and blue on the right, as another program stores it. */
function film(name: string, ...format: string[]) {
  const file = test.info().outputPath(name);
  ffmpeg(
    ...["-f", "lavfi", "-i"],
    `color=0xff0000:s=320x180:r=25:d=${SECONDS},drawbox=160:0:160:180:0x0000ff:fill`,
    ...[...SOUND, "-ac", "2", ...format, file],
  );
  return file;
}
const oldFilm = (name = "Holiday.avi") =>
  film(name, ...["-c:v", "mpeg4", "-vtag", "XVID", "-c:a", "libmp3lame"]);
/** No browser can read AC-3, but many cameras write it. */
const cameraFilm = (name: string) =>
  film(name, ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "ac3"]);
const usualFilm = (name: string) =>
  film(name, ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const problem = (page: Page) => dialog(page).getByRole("alert");
const projectName = (page: Page) => page.getByLabel("Project name");
const toast = (page: Page) => page.locator(".toast");
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();

async function choose(page: Page, ...files: string[]) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(files);
}
/** Nothing can be converted until this is called, however fast a device is. */
async function holdConverter(page: Page) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/ffmpeg/*/ffmpeg-core.wasm", async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  return release;
}
const expectFilm = (page: Page) =>
  expect
    .poll(() => colors(page, [0.2, 0.5], [0.8, 0.5]))
    .toEqual(["red", "blue"]);

test("a film from before the web is edited and exported like any other", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await haveCores(page, 4);
  const source = oldFilm();
  await choose(page, source);
  await expect(projectName(page)).toHaveValue("Holiday", { timeout: 30_000 });
  await expect(dialog(page)).toHaveCount(0);
  await expectFilm(page);
  await expect(page.locator(".audio-peaks")).toBeVisible();

  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  const { streams, format } = factsOf(file);
  expect(streams.map(({ codec_name }) => codec_name)).toEqual(["h264", "aac"]);
  expect(isAsLong(format)).toBe(true);
  // Not a word about a sound that is not there would be the worst of all.
  const [heard, before] = [file, source].map((file) =>
    decodeSound(file).level(TONE, 1, 5),
  );
  expect(Math.abs(heard - before)).toBeLessThan(1);
});

test("what a camera has filmed stays as it is, and only its sound is new", async ({
  page,
}) => {
  const source = cameraFilm("00012.MTS");
  await choose(page, source);
  await expect(projectName(page)).toHaveValue("00012", { timeout: 30_000 });
  await expectFilm(page);
  const saved = await saveVideo(page);
  const { streams, format } = factsOf(saved.path);
  expect(streams).toMatchObject([
    { codec_name: "h264", width: 320, height: 180 },
    { codec_name: "aac", channels: 2, sample_rate: "48000" },
  ]);
  expect(isAsLong(format)).toBe(true);
  expect(picturesOf(saved.path)).toBe(picturesOf(source));
  const [heard, before] = [saved.path, source].map((file) =>
    decodeSound(file).level(TONE, 1, 5),
  );
  expect(Math.abs(heard - before)).toBeLessThan(0.5);
});

test("what somebody has cut out of a film does not come back", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Red, then green, then blue, each with a tone of its own.
  const tones = [440, 1000, 1700];
  const scenes = ["0xff0000", "0x00ff00", "0x0000ff"].flatMap(
    (color, scene) => [
      `color=${color}:s=320x180:r=25:d=2`,
      `sine=${tones[scene]}:r=48000:d=2`,
    ],
  );
  const whole = test.info().outputPath("Whole.mp4");
  ffmpeg(
    ...scenes.flatMap((scene) => ["-f", "lavfi", "-i", scene]),
    ...["-filter_complex", "concat=n=3:a=1", "-c:v", "libx264"],
    ...["-pix_fmt", "yuv420p", "-c:a", "aac", whole],
  );
  // Some programs only write down that the middle should not be played.
  const parts = [
    [2, 0],
    [2, 4],
  ] as const;
  const source = test.info().outputPath("Party.mp4");
  const cut = await withEdits(new Blob([await fs.readFile(whole)]), {
    ...{ vide: parts, soun: parts },
  });
  await fs.writeFile(source, new Uint8Array(await cut.arrayBuffer()));

  await choose(page, source);
  await expect(projectName(page)).toHaveValue("Party", { timeout: 30_000 });
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["red"]);
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await page.getByLabel("Video playhead").fill("2.2");
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["blue"]);
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  expect(isAsLong(factsOf(file).format, 4)).toBe(true);
  const sound = decodeSound(file);
  const heard = (from: number, to: number) =>
    tones.map((tone) => sound.level(tone, from, to) > -40);
  expect(heard(0.2, 1.8)).toEqual([true, false, false]);
  expect(heard(2.2, 3.8)).toEqual([false, false, true]);
  /** How much red, green and blue there is. */
  const seen = (time: string) =>
    [
      ...ffmpeg(
        ...["-ss", time, "-i", file, "-frames:v", "1", "-s", "1x1"],
        ...["-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
      ),
    ].map((amount) => amount > 128);
  expect(seen("1")).toEqual([true, false, false]);
  expect(seen("3")).toEqual([false, false, true]);
});

test("a sound file that only some programs know is a podcast with its cover", async ({
  page,
}) => {
  const cover = test.info().outputPath("cover.png");
  ffmpeg(
    ...["-f", "lavfi", "-i", "color=0xe00000:s=640x640"],
    ...["-frames:v", "1", cover],
  );
  const source = test.info().outputPath("episode-12.m4a");
  ffmpeg(
    ...[...SOUND, "-i", cover, "-map", "0", "-map", "1", "-c:a", "alac"],
    ...["-c:v", "copy", "-disposition:v", "attached_pic"],
    ...["-metadata", "title=Night people", source],
  );
  await choose(page, source);
  await expect(projectName(page)).toHaveValue("Night people", {
    timeout: 30_000,
  });
  await expect.poll(() => colors(page, [0.5, 0.3])).toEqual(["red"]);
  await expect(page.locator(".audio-peaks")).toBeVisible();
  const saved = await saveVideo(page, "recording");
  expect(factsOf(saved.path).streams[0]).toMatchObject({ codec_name: "aac" });
  const [heard, before] = [saved.path, source].map((file) =>
    decodeSound(file).level(TONE, 1, 5),
  );
  expect(Math.abs(heard - before)).toBeLessThan(0.5);
});

test("a recording that says nothing about its length can be exported", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Programs write it like this, so that nothing is lost if they crash.
  const source = film(
    "2026-05-04 10-15-30.mp4",
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"],
    ...["-movflags", "frag_keyframe+empty_moov+default_base_moof"],
  );
  await choose(page, source);
  await expectFilm(page);
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  expect(isAsLong(factsOf(file).format)).toBe(true);
  expect(decodeSound(file).level(TONE, 1, 5)).toBeGreaterThan(-30);
});

for (const [device, viewport] of [
  ["laptop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  test(`whoever has chosen a broken file sees why nothing happens on a ${device}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const broken = test.info().outputPath("Birthday.mp4");
    await fs.writeFile(broken, "This is no video.");
    await choose(page, broken);
    await expect(problem(page)).toHaveText(
      "ClipRune can find neither a picture nor a sound in this file. Save it as an H.264 MP4 file and import that.",
      { timeout: 30_000 },
    );
    await expect(problem(page)).toBeInViewport({ ratio: 0.95 });
    // Nothing else says so again, behind the dialog.
    await expect(toast(page)).toHaveCount(0);
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, "dialog");
    }
    // The next try begins without it.
    await page.route("https://example.com/**", (route) => route.abort());
    await unfold(dialog(page), "Paste a link");
    await page.getByLabel("Link to a video").fill("https://example.com/a.mp4");
    await button(page, "Import link").click();
    await expect(problem(page)).toHaveCount(1);
    await expect(problem(page)).toContainText("Could not download that link.");
    await expect(problem(page)).toBeInViewport({ ratio: 0.95 });
    await page.getByLabel("Upload video").setInputFiles(usualFilm("Good.mp4"));
    await expect(projectName(page)).toHaveValue("Good");
    await expect(dialog(page)).toHaveCount(0);
  });

test("nobody has to wait for a file, and nobody loses it by a stray click", async ({
  page,
}) => {
  const release = await holdConverter(page);
  const source = oldFilm();
  await choose(page, source);
  const converting = dialog(page).getByText("Converting “Holiday.avi”…");
  await expect(converting).toBeVisible();
  await expect(page).toHaveTitle("0% Converting “Holiday.avi” · ClipRune");
  await expect(dialog(page)).toContainText("Nothing leaves your device.");
  for (const theme of ["light", "dark"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, "dialog");
  }
  // It asks once.
  await page.keyboard.press("Escape");
  await expect(problem(page)).toHaveText(
    "This file is not ready yet, and would have to start again. Close anyway",
  );
  await expect(problem(page)).toBeInViewport({ ratio: 0.95 });
  await expect(converting).toBeVisible();

  await button(page, "Cancel").click();
  await expect(converting).toHaveCount(0);
  await expect(problem(page)).toHaveCount(0);
  await expect(page).toHaveTitle(/^ClipRune/);
  await page.getByLabel("Upload video").setInputFiles(source);
  await expect(converting).toBeVisible();
  // The warning was about the last one.
  await expect(problem(page)).toHaveCount(0);
  await button(page, "Close dialog").click();
  await problem(page).getByRole("button", { name: "Close anyway" }).click();
  await expect(dialog(page)).toHaveCount(0);

  release();
  await button(page, "Import a video").click();
  await expect(converting).toHaveCount(0);
  await page.getByLabel("Upload video").setInputFiles(source);
  await expect(projectName(page)).toHaveValue("Holiday", { timeout: 30_000 });
  await button(page, "Back to projects").click();
  // Nothing has become of those that nobody wanted to wait for.
  await expect(page.locator(".project-card")).toHaveCount(1);
});

test("a file dropped at home shows how far it is, and opens by itself", async ({
  page,
}) => {
  const release = await holdConverter(page);
  await page.goto("/");
  await expect(button(page, "Import a video")).toBeVisible();
  await dropFiles(page, [oldFilm("Holiday.wmv")]);
  await expect(dialog(page)).toContainText("Converting “Holiday.wmv”…");
  release();
  await expect(projectName(page)).toHaveValue("Holiday", { timeout: 30_000 });
  await expect(dialog(page)).toHaveCount(0);
});

test("one of several files can be converted while the list is open", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const release = await holdConverter(page);
  await choose(page, oldFilm("1 Beach.avi"), usualFilm("2 Sunset.mp4"));
  const rows = dialog(page).getByRole("listitem");
  await expect(rows).toContainText(["1 Beach.avi", "2 Sunset.mp4"]);
  await expect(rows.first()).toContainText("Converting… 0%");
  await expect(button(page, "Create project")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(problem(page)).toHaveText(
    "“1 Beach.avi” is not ready yet, and would have to start again. Close anyway",
  );
  release();
  await expect(rows).toContainText(["00:06", "00:06"], { timeout: 30_000 });
  // There is nothing to lose anymore.
  await expect(problem(page)).toHaveCount(0);
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText(
    "Your 2 videos are in one project now, with a clip for each of them.",
    { timeout: 60_000 },
  );
  await expectFilm(page);
  await page.getByLabel("Video playhead").fill("9");
  await expectFilm(page);
  const saved = await saveVideo(page);
  expect(isAsLong(factsOf(saved.path).format, 2 * SECONDS)).toBe(true);
  for (const [from, to] of [
    [1, 5],
    [7, 11],
  ])
    expect(decodeSound(saved.path).level(TONE, from, to)).toBeGreaterThan(-30);
});

test("music and videos over a clip may be of any kind, too", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const release = await holdConverter(page);
  await choose(page, usualFilm("Talk.mp4"));
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await openTool(page, "Sound");
  const theme = test.info().outputPath("Evening walk.aiff");
  ffmpeg("-f", "lavfi", "-i", "sine=880:r=48000:d=8", theme);
  await page.getByLabel("Music file").setInputFiles(theme);
  const tools = page.locator(".inspector");
  const news = tools.getByRole("status").filter({ hasText: "Converting" });
  await expect(news).toContainText("Converting “Evening walk.aiff”… 0%");
  await news.getByRole("button", { name: "Cancel" }).click();
  await expect(news).toHaveCount(0);
  await expect(page.getByLabel("Music volume")).toHaveCount(0);
  await expect(button(page, "Add music")).toBeEnabled();

  await openTool(page, "B-roll");
  await page.getByLabel("Picture files").setInputFiles(oldFilm("Waves.avi"));
  await expect(news).toContainText("Converting “Waves.avi”… 0%");
  await news.getByRole("button", { name: "Cancel" }).click();
  await expect(news).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  release();
  await page
    .getByLabel("Picture files")
    .setInputFiles(test.info().outputPath("Waves.avi"));
  await expect(toast(page)).toContainText("Added your video.", {
    timeout: 30_000,
  });
  await expectFilm(page);

  // An app for music knows such files, so nobody expects a new project.
  await dropFiles(page, [theme]);
  await expect(toast(page)).toContainText(
    "“Evening walk” plays under every clip.",
    { timeout: 30_000 },
  );
  await openTool(page, "Sound");
  await expect(page.getByLabel("Music volume")).toBeVisible();
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  expect(decodeSound(file).level(880, 1, 5)).toBeGreaterThan(-60);
});

test("edits are saved while the source of a project is converted", async ({
  page,
  context,
}) => {
  const release = await holdConverter(page);
  const source = oldFilm();
  await page.goto("/");
  await newProject(page);
  const project = createProject("Holiday", SECONDS, "Holiday.avi", 320, 180);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "holiday.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const attach = page.getByLabel("Reattach source video", { exact: true });
  await attach.setInputFiles(source);
  const news = page.locator(".missing-media");
  await expect(news).toContainText("Converting “Holiday.avi”… 0%");
  await projectName(page).fill("Holiday in May");
  await expect(page.getByText("Saved on this device")).toBeVisible();
  // Whatever happens to this tab now, the other one has it.
  const other = await context.newPage();
  await other.goto("/");
  await expect(
    other.getByRole("button", { name: "Open Holiday in May" }),
  ).toBeVisible();
  await other.close();

  await news.getByRole("button", { name: "Cancel" }).click();
  await expect(news).toContainText("Attach Holiday.avi");
  release();
  await attach.setInputFiles(source);
  await expect(toast(page)).toContainText("Source video attached.", {
    timeout: 30_000,
  });
  await expect(projectName(page)).toHaveValue("Holiday in May");
  await expectFilm(page);
});

test("nobody has to look for why a sound cannot be read on a phone", async ({
  page,
}) => {
  // It has to be asked for on this one, so there is something to look for.
  await haveCores(page, 2);
  await page.setViewportSize({ width: 390, height: 844 });
  await choose(page, usualFilm("Talk.mp4"));
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await replaceSource(page, cameraFilm("Unheard.mp4"));
  await page.reload();
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  await sections.getByRole("button", { name: "Preview" }).click();
  await button(page, "Show audio waveform").click();
  const news = page
    .getByRole("region", { name: "Timeline" })
    .getByRole("alert");
  await expect(news).toContainText("This browser cannot read this sound.");
  // The sections are a bar in front of the end of the page.
  const bar = (await sections.boundingBox())!;
  await expect
    .poll(async () => {
      const { y, height } = (await news.boundingBox())!;
      return y + height;
    })
    .toBeLessThan(bar.y);
  await expect(news).toBeInViewport({ ratio: 0.95 });
});

test("a project from before can have a sound that everybody hears", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await haveCores(page, 4);
  await choose(page, usualFilm("Talk.mp4"));
  await expect(page.getByText("Saved on this device")).toBeVisible();
  // Files like this one were opened without a word, and stayed silent.
  await replaceSource(page, cameraFilm("Unheard.mp4"));
  await page.reload();
  await expectFilm(page);

  const timeline = page.getByRole("region", { name: "Timeline" });
  const news = timeline.getByRole("alert");
  await expect(news).toHaveText(
    "This browser cannot read this sound. Convert it on this device",
  );
  await expect(news).toBeInViewport({ ratio: 0.95 });
  const { width, height } = (await news.boundingBox())!;
  expect(width / height).toBeGreaterThan(10);
  for (const theme of ["light", "dark"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, ".editor");
  }

  const release = await holdConverter(page);
  await news.getByRole("button", { name: "Convert it on this device" }).click();
  await expect(news).toHaveCount(0);
  await expect(timeline.getByRole("status")).toContainText(
    "Converting “Talk.mp4”… 0%",
  );
  await expect(button(page, "Show audio waveform")).toBeDisabled();
  release();
  await expect(toast(page)).toContainText(
    "Your browser can read this sound now.",
    { timeout: 30_000 },
  );
  // Nobody has to ask for it again.
  await expect(page.locator(".audio-peaks")).toBeVisible();
  const saved = await saveVideo(page);
  expect(path.basename(saved.name)).toBe("Talk.mp4");
  expect(picturesOf(saved.path)).toBe(
    picturesOf(test.info().outputPath("Unheard.mp4")),
  );
  expect(decodeSound(saved.path).level(TONE, 1, 5)).toBeGreaterThan(-30);
});
