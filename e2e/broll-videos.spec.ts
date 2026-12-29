import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { writeFileSync } from "node:fs";
import type { Clip, Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { dropFiles } from "./helpers/drop";
import {
  numberedFilm,
  numberIn,
  numbersOf,
  pitchOf,
} from "./helpers/numbered-film";
import { tapSpeakers } from "./helpers/speakers";
import { backup, makeFilm, openTalk } from "./helpers/talk";
import { unfold } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name })
    .click();
const toast = (page: Page, text: string) =>
  page.locator(".toast").filter({ hasText: text });
const list = (page: Page) =>
  page.getByRole("list", { name: "B-roll in this clip" });
const entry = (page: Page, name: RegExp) =>
  list(page).getByRole("button", { name });
const files = (page: Page) => page.getByLabel("Picture files");
/** So many pictures are in a second of everything here. */
const RATE = 30;

/** Eight gray seconds, so that whatever has a number is the other video. */
const openClip = (
  page: Page,
  testInfo: TestInfo,
  { clip = {}, ...changes }: Partial<Project> & { clip?: Partial<Clip> } = {},
) =>
  openTalk(
    page,
    testInfo,
    {
      aspect: "16:9",
      clips: [{ id: "one", title: "Clip 1", start: 0, end: 8, ...clip }],
      ...changes,
    },
    { width: 640, height: 360, color: "gray", seconds: 8 },
  );
/** Goes to a moment, and waits for the picture that belongs there. */
async function expectAt(page: Page, time: number, picture: number) {
  await page.getByLabel("Video playhead").fill(`${time}`);
  await expect.poll(() => numberIn(page), `at ${time} s`).toBe(picture);
}
/** The place of the file that somebody gets. */
async function exported(page: Page, testInfo: TestInfo, method?: "capture") {
  await button(page, "Export clip").click();
  await page.getByLabel("Video format").selectOption("webm");
  if (method) {
    await unfold(page, "If something looks wrong");
    await page.getByLabel("Export method").selectOption(method);
  }
  const downloading = page.waitForEvent("download", { timeout: 90_000 });
  await button(page, "Export video").click();
  const file = testInfo.outputPath(`${method ?? "direct"}.webm`);
  await (await downloading).saveAs(file);
  await button(page, "Close dialog").click();
  return file;
}

test("a video over a clip shows each picture where it belongs, in the editor and in the file", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await openClip(page, testInfo);
  await openTool(page, "B-roll");
  await page.getByLabel("Video playhead").fill("1");
  await files(page).setInputFiles(numberedFilm(testInfo, "waves.mp4"));
  await expect(toast(page, "Added your video.")).toContainText(
    "Drag it on the timeline to move it.",
  );
  const waves = entry(page, /waves/);
  await expect(waves).toContainText("00:01.0 · 5.0 of 10.0 s");
  await expect(waves).toHaveAttribute("aria-expanded", "true");
  await expectAt(page, 2.55, 46);
  await expectAt(page, 5.45, 133);
  await expectAt(page, 0.5, -1);
  await expectAt(page, 6.5, -1);

  // Looking for where it begins is one step, however long it takes.
  await page.getByLabel("Video playhead").fill("2.55");
  const begins = page.getByLabel("Begins at");
  for (const time of ["1", "3", "2"]) await begins.fill(time);
  await expect.poll(() => numberIn(page)).toBe(106);
  await button(page, "Undo").click();
  await expect.poll(() => numberIn(page)).toBe(46);
  await expect(begins).toHaveValue("0");
  await button(page, "Redo").click();
  await expect.poll(() => numberIn(page)).toBe(106);

  // What is seen later stays where it is when its beginning is taken away.
  const block = page.getByTitle("waves: drag to move, click to change");
  const size = (await block.boundingBox())!;
  const edge = (await block.locator('[data-edge="start"]').boundingBox())!;
  const at = [edge.x + edge.width / 2, edge.y + edge.height / 2] as const;
  await page.mouse.move(...at);
  await page.mouse.down();
  await page.mouse.move(at[0] + size.width / 10, at[1]);
  await page.mouse.move(at[0] + size.width / 5, at[1]);
  await page.mouse.up();
  await expect(waves).toContainText("00:02.0 · 4.0 of 10.0 s");
  await expect(begins).toHaveValue("3");
  await expectAt(page, 2.55, 106);
  await expectAt(page, 1.5, -1);

  const pictures = numbersOf(await exported(page, testInfo));
  expect(pictures).toHaveLength(240);
  // It fades in and out. Between that, there is exactly one after the other.
  const [first, last] = [69, 173];
  expect(pictures.slice(0, 60).every((number) => number === -1)).toBe(true);
  expect(pictures.slice(first, last)).toEqual(
    Array.from({ length: last - first }, (_, index) => first + index + 30),
  );
  expect(pictures.slice(180).every((number) => number === -1)).toBe(true);

  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await expect(block).toBeVisible();
  await expectAt(page, 3.05, 121);
});

test("a video over a clip plays with it, and is recorded like that", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  // It goes by as fast as ever, however fast the clip is and what it leaves out.
  await openClip(page, testInfo, {
    clip: { speed: 2, cuts: [{ kind: "manual", start: 2, end: 3 }] },
  });
  await openTool(page, "B-roll");
  await files(page).setInputFiles(numberedFilm(testInfo, "waves.mp4"));
  await expect(toast(page, "Added your video.")).toBeVisible();
  await page.getByLabel("Stays for").fill("3.5");
  await expectAt(page, 1.1, 16);
  await expectAt(page, 5.1, 61);

  await page.getByLabel("Video playhead").fill("0");
  await button(page, "Play").click();
  const seen: number[] = [];
  await expect
    .poll(async () => {
      seen.push(await numberIn(page));
      return seen.at(-1);
    })
    .toBeGreaterThan(40);
  await button(page, "Pause").click();
  // It went through its pictures instead of jumping, and rests with the clip.
  expect(new Set(seen.filter((number) => number >= 0)).size).toBeGreaterThan(3);
  const time = await page
    .locator(".source-video")
    .evaluate((video) => (video as HTMLVideoElement).currentTime);
  const moment = (time > 3 ? time - 1 : time) / 2;
  await expect
    .poll(async () => Math.abs((await numberIn(page)) - moment * RATE))
    .toBeLessThan(2);

  const recorded = await exported(page, testInfo, "capture");
  const pictures = numbersOf(recorded, RATE);
  // A busy machine is late, but never lost.
  for (const time of [1, 1.5, 2, 2.5]) {
    const late = time * RATE - pictures[Math.round(time * RATE)];
    expect(Math.abs(late), `${late} pictures at ${time} s`).toBeLessThan(15);
  }
});

test("a short video starts over, for as long as somebody wants to see it", async ({
  page,
}, testInfo) => {
  await openClip(page, testInfo);
  await openTool(page, "B-roll");
  await files(page).setInputFiles(
    numberedFilm(testInfo, "blink.mp4", { seconds: 1 }),
  );
  // Short ones are seen several times from the start.
  await expect(entry(page, /blink/)).toContainText("00:00.0 · 3.0 s");
  await expect(
    page.getByText("It is over after 1.0 s, and starts over then."),
  ).toBeVisible();
  await expectAt(page, 0.55, 16);
  await expectAt(page, 1.55, 16);
  await page.getByLabel("Begins at").fill("0.5");
  await expect(
    page.getByText("It is over after 0.5 s, and starts over then."),
  ).toBeVisible();
  await expectAt(page, 2.15, 19);
  await page.getByLabel("Stays for").fill("0.5");
  await expect(entry(page, /blink/)).toContainText("0.5 of 1.0 s");
  await expect(page.getByText(/and starts over then/)).toHaveCount(0);
});

test("the own sound of a video over a clip belongs to its pictures, for whoever wants to hear it", async ({
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  const heard = await tapSpeakers(page);
  await openClip(page, testInfo);
  await openTool(page, "B-roll");
  await page.getByLabel("Video playhead").fill("1");
  await files(page).setInputFiles(numberedFilm(testInfo, "waves.mp4"));
  const volume = page.getByLabel("Its own sound");
  await expect(volume).toHaveValue("0");
  await expect(volume).toHaveAttribute("aria-valuetext", "Off");
  const block = page.getByTitle("waves: drag to move, click to change");
  await expect(block.locator("svg")).toHaveCount(0);
  await page.getByLabel("Begins at").fill("2");
  await volume.fill("100");
  await expect(block.locator("svg")).toBeInViewport({ ratio: 1 });

  /** The second of the video that is seen at a moment of the clip. */
  const secondAt = (time: number) =>
    time >= 1 && time < 6 ? Math.floor(time - 1 + 2) : -1;
  const place = () =>
    page
      .locator(".source-video")
      .evaluate((video) => (video as HTMLVideoElement).currentTime);
  await button(page, "Repeat").click();
  await button(page, "Play").click();
  const found = new Set<number>();
  await expect
    .poll(
      async () => {
        // What is measured is a moment old when somebody gets to know it.
        const second = secondAt((await place()) - 0.25);
        const right = await heard(pitchOf(second));
        const wrong = await heard(pitchOf(second + 1));
        if (second < 0 || secondAt(await place()) !== second) return found.size;
        expect(wrong, `in second ${second}`).toBeLessThan(-60);
        // Reading it from its file takes a moment.
        if (right > -45) found.add(second);
        return found.size;
      },
      { intervals: [50], timeout: 30_000 },
    )
    .toBeGreaterThan(2);
  await button(page, "Pause").click();
  await volume.fill("50");

  for (const method of [undefined, "capture"] as const) {
    const { level } = decodeSound(await exported(page, testInfo, method));
    // Recordings can be a bit late.
    const early = method ? 0.35 : 0.25;
    for (const [begin, second] of [
      [1, 2],
      [3, 4],
      [5, 6],
    ]) {
      const loud = level(pitchOf(second), begin + early, begin + 0.75);
      // Half as loud as the voice, for an ear.
      expect(loud, `${method} at ${begin} s`).toBeGreaterThan(-35);
      expect(loud).toBeLessThan(-26);
      const other = level(pitchOf(second), begin + 1 + early, begin + 1.95);
      expect(other).toBeLessThan(loud - 25);
    }
    for (const second of [0, 1, 2, 7])
      for (const from of [0.1, 6.5])
        expect(level(pitchOf(second), from, from + 0.8)).toBeLessThan(-60);
    // The video under it is as loud as ever.
    expect(level(330, 2, 5)).toBeCloseTo(level(330, 6.5, 7.5), 0);
  }
});

test("a video without a sound says so, and does not get in the way", async ({
  page,
}, testInfo) => {
  await openClip(page, testInfo, { clip: { end: 2 } });
  await openTool(page, "B-roll");
  const waves = numberedFilm(testInfo, "waves.mp4", { silent: true });
  await files(page).setInputFiles(waves);
  const reason = page.getByText("This video has no sound.");
  await expect(entry(page, /waves/)).toBeVisible();
  await expect(reason).toHaveCount(0);
  await page.getByLabel("Its own sound").fill("40");
  await expect(reason).toBeVisible();
  const { seconds, level } = decodeSound(await exported(page, testInfo));
  expect(seconds).toBeCloseTo(2, 1);
  expect(level(330, 0.5, 1.5)).toBeGreaterThan(-25);
  // Another file has one.
  const choosing = page.waitForEvent("filechooser");
  await button(page, "Use another video").click();
  await (await choosing).setFiles(numberedFilm(testInfo, "boats.mp4"));
  await expect(entry(page, /boats/)).toBeVisible();
  await expect(page.getByLabel("Its own sound")).toHaveValue("40");
  await expect(reason).toHaveCount(0);
});

test("a project from another device says which videos it needs, and keeps their part", async ({
  page,
}, testInfo) => {
  const place = { start: 1, end: 5, own: true };
  const film = { seconds: 10, from: 2 };
  await openClip(page, testInfo, {
    broll: [{ id: "far", ...place, prompt: "waves", film }],
  });
  await button(page, "Export clip").click();
  await expect(
    page.getByText(
      "One B-roll video is missing on this device. Your video is shown instead of it.",
    ),
  ).toBeVisible();
  await button(page, "Close dialog").click();
  await openTool(page, "B-roll");
  await expect(entry(page, /waves/)).toContainText("no video");
  await entry(page, /waves/).click();
  await expect(
    page.getByText("This video is not on this device."),
  ).toBeVisible();
  await expectAt(page, 2.05, -1);

  const choose = async (name: string) => {
    const choosing = page.waitForEvent("filechooser");
    await page
      .getByRole("button", { name: /^(Choose the file again|Use another)/ })
      .click();
    await (await choosing).setFiles(numberedFilm(testInfo, name));
  };
  await choose("waves.mp4");
  await expect(page.getByText(/not on this device/)).toHaveCount(0);
  await expect.poll(() => numberIn(page)).toBe(91);
  // Another one is seen from its beginning.
  await choose("boats.mp4");
  await expect(entry(page, /boats/)).toBeVisible();
  await expect.poll(() => numberIn(page)).toBe(31);
  const [item] = (await backup(page)).broll!;
  expect(item).toMatchObject({ prompt: "boats", start: 1, end: 5 });
  expect(item.film!.from).toBeUndefined();
  expect(item.film!.seconds).toBeCloseTo(10, 1);
});

test("dropped videos are shown over the clip if that is what somebody is doing", async ({
  page,
}, testInfo) => {
  await openClip(page, testInfo);
  const waves = numberedFilm(testInfo, "waves.mp4", { seconds: 3 });
  const boats = numberedFilm(testInfo, "boats.mp4", { seconds: 2 });
  await openTool(page, "B-roll");
  await dropFiles(page, [waves, boats], () =>
    expect(page.locator(".drop-overlay")).toContainText(
      "shown over this clip, from the playhead on",
    ),
  );
  await expect(toast(page, "Added 2 videos.")).toBeVisible();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await expect(entry(page, /boats/)).toContainText("00:03.0 · 2.0 s");

  // Otherwise they become a part of the project, or that is one click away.
  await openTool(page, "Captions");
  await page.getByLabel("Video playhead").fill("6");
  await dropFiles(page, [waves]);
  const dialog = page.getByRole("dialog", { name: "Videos in this project" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Show it over your clip instead, as B-roll" })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, "Added your video.")).toBeVisible();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expectAt(page, 6.55, 16);
  await toast(page, "Added your video.")
    .getByRole("button", { name: "Take it out" })
    .click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await expect.poll(() => numberIn(page)).toBe(-1);
});

test("files without a picture are refused with a reason", async ({
  page,
}, testInfo) => {
  await openClip(page, testInfo);
  await openTool(page, "B-roll");
  const broken = testInfo.outputPath("broken.mp4");
  writeFileSync(broken, "This is no video.");
  await files(page).setInputFiles(broken);
  const reason =
    "ClipRune can find neither a picture nor a sound in this file.";
  await expect(toast(page, reason)).toBeVisible();
  // One of them does not keep the other from being added.
  const waves = numberedFilm(testInfo, "waves.mp4", { seconds: 2 });
  await files(page).setInputFiles([broken, waves]);
  await expect(toast(page, "Added 1 of 2 videos.")).toContainText(reason);
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
});

for (const [device, viewport] of [
  ["laptop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  test(`the tool for videos over a clip can be used by everybody on a ${device}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await openClip(page, testInfo, {
      broll: [
        ...[{ id: "far", start: 6, end: 8, prompt: "waves", own: true }],
      ].map((item) => ({ ...item, film: { seconds: 4 } })),
    });
    if (device === "phone")
      await page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name: "Style" })
        .click();
    await openTool(page, "B-roll");
    const film = { width: 640, height: 640, color: "blue", seconds: 3 };
    await files(page).setInputFiles(makeFilm(testInfo, film, "boats.mp4"));
    await expect(entry(page, /boats/)).toHaveAttribute("aria-expanded", "true");
    await page.getByLabel("Its own sound").fill("30");
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, ".inspector");
    }
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    expect(wide).toBeLessThanOrEqual(0);
  });
