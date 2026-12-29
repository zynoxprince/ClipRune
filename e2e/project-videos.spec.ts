import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import type { Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { dropFiles } from "./helpers/drop";
import { colors, watchColors } from "./helpers/preview-colors";
import { fakeSpeech } from "./helpers/speech";
import {
  backup,
  makeFilm,
  openTalk,
  openTrip,
  type Film,
} from "./helpers/talk";
import { fromMenu, inMenu } from "./helpers/menu";
import { haveCores } from "./helpers/cores";
import { keepsWhatIsHeard } from "./helpers/kept-sound";
import { renameClip } from "./helpers/clips";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const list = (page: Page) => dialog(page).locator("li");
const names = (page: Page) => list(page).locator("strong");
const toast = (page: Page) => page.locator(".toast");
const titles = (page: Page) =>
  page.getByRole("button", { name: /^CLIP \d+/i }).locator("strong");
const saved = (page: Page) =>
  expect(page.getByText("Saved on this device", { exact: true })).toBeVisible();
const addVideos = (page: Page) => fromMenu(page, "Add videos");

const RED: Film = { width: 320, height: 180, seconds: 6, tone: 330 };
const GREEN: Film = { ...RED, color: "0x00ff00", seconds: 2, tone: 550 };
const BLUE: Film = { ...RED, color: "0x0000ff", seconds: 4, tone: 770 };
const said = (id: string, start: number, end: number, text: string) => ({
  ...{ id, start, end, text },
});
/** One red video with a clip and a caption. */
const RED_PROJECT: Partial<Project> = {
  cues: [said("hello", 1, 3, "Hello there")],
  clips: [{ id: "first", title: "The beginning", start: 0, end: 5 }],
};

/** Goes to a moment, and says what color is seen there. */
async function colorAt(page: Page, time: number) {
  await page.getByLabel("Video playhead").fill(String(time));
  const seen = () => colors(page, [0.5, 0.5]);
  await expect.poll(seen).not.toEqual(["mixed"]);
  // The picture of this moment takes a while to come.
  await page.waitForTimeout(250);
  return (await seen())[0];
}
/** Chooses files for the list of videos, once it knows the others. */
async function addTo(page: Page, ...files: string[]) {
  const count = await list(page).count();
  await page
    .getByLabel("Add more videos", { exact: true })
    .setInputFiles(files);
  await expect(list(page)).toHaveCount(count + files.length);
  await expect(page.getByText("Looking into it…")).toHaveCount(0);
}
/** Exports the selected clip, and returns the file. */
async function exported(page: Page) {
  const waiting = page.waitForEvent("download");
  await button(page, "Export clip").click();
  await button(page, "Export video").click();
  return (await (await waiting).path())!;
}
/** What is seen in the middle of a file, ten times a second. */
function colorsIn(file: string) {
  const pixels = execFileSync("ffmpeg", [
    ...["-v", "error", "-i", file, "-vf", "fps=10,scale=1:1"],
    ...["-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  return Array.from({ length: pixels.length / 3 }, (_, index) => {
    const color = [...pixels.subarray(index * 3, index * 3 + 3)];
    return ["red", "green", "blue"][color.indexOf(Math.max(...color))];
  });
}

test("a new video gets a clip in the project that is open", async ({
  page,
}, testInfo) => {
  const before = await openTalk(page, testInfo, RED_PROJECT, RED);
  // With a single video there is nothing else to do than to choose another.
  const asking = page.waitForEvent("filechooser");
  await addVideos(page);
  await (await asking).setFiles(makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await expect(dialog(page)).toContainText("Videos in this project");
  await expect(names(page)).toHaveText(["talk.mp4", "Sunset.mp4"]);
  await expect(list(page).nth(1)).toContainText("New · 00:02.0 · 320 × 180");
  await expect(list(page).nth(0)).not.toContainText("New");
  // Without its own video, it would be another project.
  await expect(button(page, "Leave out talk.mp4")).toHaveCount(0);
  await expect(button(page, "A clip of its own")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Add 1 video").click();
  await expect(toast(page)).toContainText(
    "Added one video, with a clip of its own.",
  );
  await expect(dialog(page)).toHaveCount(0);
  await expect(titles(page)).toHaveText(["The beginning", "Sunset"]);
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["green"]);

  const { parts, cues, clips, duration, name } = await backup(page);
  expect(parts).toEqual([
    { name: "talk.mp4", start: 0 },
    { name: "Sunset.mp4", start: 6 },
  ]);
  expect({ cues, duration, name }).toEqual({
    ...{ cues: before.cues, duration: 8, name: before.name },
  });
  expect(clips).toEqual([
    before.clips[0],
    expect.objectContaining({ title: "Sunset", start: 6, end: 8 }),
  ]);
  const file = await exported(page);
  expect(new Set(colorsIn(file))).toEqual(new Set(["green"]));
  const sound = decodeSound(file);
  expect(sound.level(550, 0.1, 1.9)).toBeGreaterThan(-30);
  expect(sound.level(330, 0, 2)).toBeLessThan(-60);
});

test("the videos of before come back with undo, and go again with redo", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, RED_PROJECT, RED);
  await saved(page);
  // They have to come from what this device has stored.
  await page.reload();
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["red"]);
  await addVideos(page);
  await addTo(page, makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await button(page, "Move Sunset.mp4 up").click();
  await button(page, "Add 1 video").click();
  await expect(titles(page)).toHaveText(["Sunset", "The beginning"]);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  await saved(page);
  // Something else that belongs to the new videos, and goes with them.
  await renameClip(page, "The end");
  await expect(titles(page)).toHaveText(["The end", "The beginning"]);

  await button(page, "Undo").click();
  await expect(titles(page)).toHaveText(["Sunset", "The beginning"]);
  await button(page, "Undo").click();
  await expect(titles(page)).toHaveText(["The beginning"]);
  const back = await backup(page);
  expect(back).toMatchObject({ ...RED_PROJECT, duration: 6 });
  expect(back.parts).toBeUndefined();
  expect(await colorAt(page, 0.5)).toBe("red");
  expect(await colorAt(page, 5.9)).toBe("red");
  await saved(page);

  await button(page, "Redo").click();
  await expect(titles(page)).toHaveText(["Sunset", "The beginning"]);
  expect(await colorAt(page, 0.5)).toBe("green");
  expect(await colorAt(page, 2)).toBe("red");
  expect((await backup(page)).cues).toEqual([
    said("hello", 3, 5, "Hello there"),
  ]);
  await saved(page);
  await page.reload();
  await expect(titles(page)).toHaveText(["Sunset", "The beginning"]);
  expect(await colorAt(page, 0.5)).toBe("green");
  expect(await colorAt(page, 7.9)).toBe("red");
});

test("going back to the videos of before is not lost for what is heard", async ({
  page,
}, testInfo) => {
  await haveCores(page, 4);
  await keepsWhatIsHeard(page);
  await openTalk(page, testInfo, RED_PROJECT, RED);
  await addVideos(page);
  await addTo(page, makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await button(page, "Add 1 video").click();
  await expect(titles(page)).toHaveText(["The beginning", "Sunset"]);
  // ClipRune listens to them by itself, and is done at the wrong moment.
  await page.waitForTimeout(2_000);
  await page.evaluate(() => {
    document
      .querySelector<HTMLElement>(".editor-heading [aria-label=Undo]")!
      .click();
    (window as unknown as { __tell(): void }).__tell();
  });
  await expect(titles(page)).toHaveText(["The beginning"]);
});

test("a new video can become a part of the clip", async ({
  page,
}, testInfo) => {
  await openTalk(
    page,
    testInfo,
    {
      ...RED_PROJECT,
      clips: [{ id: "all", title: "All of it", start: 0, end: 6 }],
    },
    RED,
  );
  await addVideos(page);
  await addTo(page, makeFilm(testInfo, GREEN, "Intro.mp4"));
  // A project with one clip of everything goes on like that.
  await expect(button(page, "Part of the clip")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog(page)).toContainText(
    "“All of it” gets longer by it, at its place in this order.",
  );
  await button(page, "Move Intro.mp4 up").click();
  await button(page, "Add 1 video").click();
  await expect(toast(page)).toContainText("Added one video to “All of it”.");
  await expect(titles(page)).toHaveText(["All of it"]);
  expect((await backup(page)).clips).toEqual([
    { id: "all", title: "All of it", start: 0, end: 8 },
  ]);
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["green"]);
  const seen = await watchColors(page);
  await button(page, "Play").click();
  await expect.poll(seen).toEqual(["green", "red"]);
  await button(page, "Pause").click();

  const file = await exported(page);
  const found = colorsIn(file);
  expect(found.length).toBeGreaterThan(78);
  expect(found.slice(0, 20)).toEqual(Array(20).fill("green"));
  expect(found.slice(21, 79)).toEqual(Array(58).fill("red"));
  const { level } = decodeSound(file);
  expect(level(550, 0.1, 1.9)).toBeGreaterThan(-30);
  expect(level(550, 2.1, 7.9)).toBeLessThan(-60);
  expect(level(330, 2.1, 7.9)).toBeGreaterThan(-30);
});

/** A project of three videos, each with a clip and a caption of its own. */
const openThree = (page: Page, testInfo: TestInfo) =>
  openTrip(
    page,
    testInfo,
    { "Trip 1.mp4": RED, "Trip 2.mp4": GREEN, "Trip 3.mp4": BLUE },
    {
      cues: [
        said("red", 1, 3, "On the train"),
        said("green", 6.5, 7.5, "In the park"),
        said("blue", 9, 11, "At the sea"),
      ],
      clips: [
        { id: "a", title: "Train", start: 0, end: 5.999 },
        { id: "b", title: "Park", start: 6, end: 7.999 },
        { id: "c", title: "Sea", start: 8, end: 12 },
      ],
    },
  );

test("videos can change places, and one can be left out", async ({
  page,
}, testInfo) => {
  const before = await openThree(page, testInfo);
  await addVideos(page);
  await expect(names(page)).toHaveText([
    "Trip 1.mp4",
    "Trip 2.mp4",
    "Trip 3.mp4",
  ]);
  // There is nothing to do yet.
  await expect(button(page, "Update project")).toBeDisabled();
  await button(page, "Leave out Trip 1.mp4").click();
  await expect(dialog(page)).toContainText(
    "What you leave out takes its captions and one clip with it.",
  );
  await button(page, "Move Trip 3.mp4 up").click();
  await button(page, "Update project").click();
  await expect(toast(page)).toContainText("Left out one video.");
  await expect(titles(page)).toHaveText(["Sea", "Park"]);
  const after = await backup(page);
  expect(after).toMatchObject({
    duration: 6,
    parts: [
      { name: "Trip 3.mp4", start: 0 },
      { name: "Trip 2.mp4", start: 4 },
    ],
    cues: [
      said("blue", 1, 3, "At the sea"),
      said("green", 4.5, 5.5, "In the park"),
    ],
  });
  expect(await colorAt(page, 3.9)).toBe("blue");
  expect(await colorAt(page, 4)).toBe("green");

  await button(page, "Take it back").click();
  await expect(titles(page)).toHaveText(["Train", "Park", "Sea"]);
  expect((await backup(page)).cues).toEqual(before.cues);
  expect(await colorAt(page, 1)).toBe("red");
  expect(await colorAt(page, 6)).toBe("green");
  expect(await colorAt(page, 8)).toBe("blue");
});

test("videos dropped on a project come into it, or begin another one", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, RED_PROJECT, RED);
  await saved(page);
  const [sunset, harbor] = [
    makeFilm(testInfo, GREEN, "Sunset.mp4"),
    makeFilm(testInfo, BLUE, "Harbor.mp4"),
  ];
  await dropFiles(page, [sunset], () =>
    expect(page.locator(".drop-overlay")).toContainText("go into this project"),
  );
  await expect(names(page)).toHaveText(["talk.mp4", "Sunset.mp4"]);
  // More of them can follow while the list is there.
  await dropFiles(page, [harbor]);
  await expect(names(page)).toHaveText([
    "talk.mp4",
    "Sunset.mp4",
    "Harbor.mp4",
  ]);
  await expect(page.getByText("Looking into it…")).toHaveCount(0);
  await expect(button(page, "A clip for each")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Add 2 videos")).toBeEnabled();
  await button(page, "Leave out Sunset.mp4").click();
  await button(page, "Start a new project with it instead").click();
  await expect(page.getByLabel("Project name")).toHaveValue("Harbor");
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["blue"]);
  await saved(page);
  await button(page, "Back to projects").click();
  await expect(page.locator(".project-card h2")).toHaveText([
    "Harbor",
    "Two people",
  ]);
  await page.getByText("Two people", { exact: true }).click();
  await expect(titles(page)).toHaveText(["The beginning"]);
});

test("nothing is lost if there is no room for more", async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "media" && "full" in window)
        throw new DOMException("Storage is full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await openTalk(page, testInfo, RED_PROJECT, RED);
  await saved(page);
  await addVideos(page);
  await addTo(page, makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await page.evaluate(() => Object.assign(window, { full: true }));
  await button(page, "Add 1 video").click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "There is not enough room for this on your device. Make some in Device storage, or leave something out.",
  );
  await expect(button(page, "Add 1 video")).toBeEnabled();
  await button(page, "Cancel").click();
  await expect(titles(page)).toHaveText(["The beginning"]);
  await expect(button(page, "Undo")).toBeDisabled();
  await page.reload();
  await expect(titles(page)).toHaveText(["The beginning"]);
  expect(await colorAt(page, 5.5)).toBe("red");
});

test("the videos stay as they are while something listens to them", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, [[0.5, 2.5, "Hello from here."]]);
  await openTalk(page, testInfo, { clips: RED_PROJECT.clips }, RED);
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await button(page, "Transcribe audio").click();
  await button(page, "Download model & transcribe").click();
  await button(page, "Close dialog").click();
  await addVideos(page);
  await expect(toast(page)).toContainText(
    "ClipRune is still working with this video. Try again when that is finished.",
  );
  await expect(dialog(page)).toHaveCount(0);
  await speech.finish();
  await expect(toast(page)).toContainText(/Added \d+ captions?/);
  await addVideos(page);
  await expect(dialog(page)).toContainText("Videos in this project");
});

test("a sound wave belongs to the videos that are there", async ({
  page,
}, testInfo) => {
  await haveCores(page, 4);
  await openTalk(page, testInfo, RED_PROJECT, RED);
  const peaks = page.locator(".audio-peaks");
  // Short videos are listened to without anybody asking for it.
  await expect(peaks).toHaveCount(1);
  await addVideos(page);
  await addTo(page, makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await button(page, "Add 1 video").click();
  await expect(titles(page)).toHaveCount(2);
  // Nobody has to ask for it again.
  await expect(peaks).toHaveCount(1);
  expect((await backup(page)).waveform?.duration).toBeCloseTo(8, 1);
  await button(page, "Undo").click();
  await expect(titles(page)).toHaveCount(1);
  await expect(peaks).toHaveCount(1);
  expect((await backup(page)).waveform?.duration).toBeCloseTo(6, 1);
});

test("a podcast gets more recordings, and music stays music", async ({
  page,
}, testInfo) => {
  const [first, second, theme] = [
    ["Interview 1", 440, 3],
    ["Interview 2", 880, 4],
    ["Theme", 220, 2],
  ].map(([name, tone, seconds]) => {
    const file = testInfo.outputPath(`${name}.mp3`);
    execFileSync("ffmpeg", [
      ...["-v", "error", "-y", "-f", "lavfi", "-i"],
      ...[`sine=frequency=${tone}:duration=${seconds}`, file],
    ]);
    return file;
  });
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(first);
  await expect(page.getByLabel("Project name")).toHaveValue("Interview 1");
  await button(page, "Clips 0").click();
  await button(page, "Or add more recordings first").click();
  await expect(dialog(page)).toContainText("Recordings in this project");
  await page
    .getByLabel("Add more recordings", { exact: true })
    .setInputFiles(second);
  await button(page, "Add 1 recording").click();
  await expect(toast(page)).toContainText(
    "Added one recording, with a clip of its own.",
  );
  await expect(titles(page)).toHaveText(["Interview 2"]);

  await dropFiles(page, [theme]);
  await expect(toast(page)).toContainText("“Theme” plays under every clip.");
  const { audioOnly, parts, music } = await backup(page);
  expect(audioOnly).toBe(true);
  expect(parts?.map(({ name }) => name)).toEqual([
    path.basename(first),
    path.basename(second),
  ]);
  expect(music).toMatchObject({ name: "Theme" });
});

test("a recording of a screen and a camera stays alone", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { ...RED_PROJECT, cameraAt: 0.6 }, RED);
  await addVideos(page);
  await expect(toast(page)).toContainText(
    "A recording of a screen and a camera has two pictures, so nothing else can follow it. Start a new project for other videos.",
  );
  await expect(dialog(page)).toHaveCount(0);
  // The sample is no video that anything could follow.
  await button(page, "Back to projects").click();
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(titles(page)).toHaveCount(3);
  await expect(await inMenu(page, "Add videos")).toHaveCount(0);
});

test("the videos of a project fit on a phone, in both themes", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTalk(page, testInfo, RED_PROJECT, RED);
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips" })
    .click();
  await button(page, "Clips 1").click();
  await fromMenu(page, "Add videos", "More for clips");
  await addTo(page, makeFilm(testInfo, GREEN, "Sunset at the pier.mp4"));
  for (const theme of ["light", "dark"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, "dialog");
  }
  await expect(button(page, "Add 1 video")).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    }),
  ).toBe(0);
  await button(page, "Add 1 video").click();
  await expect(titles(page)).toHaveText([
    "The beginning",
    "Sunset at the pier",
  ]);
});
