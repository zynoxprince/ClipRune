import { expect, test, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs/promises";
import type { Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { dropFiles } from "./helpers/drop";
import { fakeSpeech } from "./helpers/speech";
import {
  backup,
  makeFilm,
  openTalk,
  openTrip,
  type Film,
} from "./helpers/talk";
import { fromMenu } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page) => page.locator(".toast");
const caption = (page: Page, number: number) =>
  page.getByLabel(`Caption ${number}`, { exact: true });

const RED: Film = { width: 320, height: 180, seconds: 6, tone: 330 };
const GREEN: Film = { ...RED, color: "0x00ff00", seconds: 2, tone: 550 };
const BLUE: Film = { ...RED, color: "0x0000ff", seconds: 4, tone: 770 };
/** Three videos, which begin at 0, 6 and 8 seconds. */
const TRIP = { "Trip 1.mp4": RED, "Trip 2.mp4": GREEN, "Trip 3.mp4": BLUE };
const said = (id: string, start: number, end: number, text: string) => ({
  ...{ id, start, end, text },
});
const HELLO = [said("hello", 1, 3, "Hello there")];
/** When something is said, and what. */
const lines = ({ cues }: Pick<Project, "cues">) =>
  cues.map(({ start, end, text }) => [start, end, text]);

/** Files with captions, as somebody else has made them. */
async function captionFiles(testInfo: TestInfo, files: Record<string, string>) {
  const paths = Object.keys(files).map((name) => testInfo.outputPath(name));
  await Promise.all(
    Object.values(files).map((text, at) => fs.writeFile(paths[at], text)),
  );
  return paths;
}

test("a new video gets captions while those of the others are corrected", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, [[0.4, 1.4, "Look at that sunset."]]);
  await openTalk(page, testInfo, { cues: HELLO }, RED);
  const asking = page.waitForEvent("filechooser");
  await fromMenu(page, "Add videos");
  await (await asking).setFiles(makeFilm(testInfo, GREEN, "Sunset.mp4"));
  await button(page, "Add 1 video").click();
  // The next step is offered right away.
  await toast(page).getByRole("button", { name: "Add captions" }).click();
  await expect(dialog(page)).toContainText(
    "“Sunset” has no captions yet. Those of the others stay as they are.",
  );
  await expect(button(page, "The one without captions")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Download model & transcribe").click();
  const { duration, excerpt } = await speech.asked();
  expect(duration).toBe(8);
  expect(excerpt?.duration).toBe(2);
  expect(excerpt?.stretches.map(({ from }) => from)).toEqual([
    { start: 6, end: 8 },
  ]);

  // Somebody works on the others in the meantime.
  await button(page, "Close dialog").click();
  await button(page, "Transcript").click();
  await caption(page, 1).fill("Hello everybody");
  await speech.finish();
  await expect(toast(page)).toContainText(
    "Added 1 caption to “Sunset”. Review the timing before exporting.",
  );
  await expect(caption(page, 2)).toHaveValue("Look at that sunset.");
  expect(lines(await backup(page))).toEqual([
    [1, 3, "Hello everybody"],
    [6.4, 7.4, "Look at that sunset."],
  ]);
  const waiting = page.getByText("“Sunset” has no captions yet.");
  await expect(waiting).toHaveCount(0);

  await button(page, "Undo").click();
  await expect(caption(page, 2)).toHaveCount(0);
  await expect(caption(page, 1)).toHaveValue("Hello everybody");
  await expect(waiting).toBeVisible();
});

test("nobody is asked twice about a video in which nobody talks", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, []);
  await openTrip(page, testInfo, TRIP, {
    cues: [...HELLO, said("sea", 9, 11, "At the sea")],
  });
  const waiting = page.getByText("“Trip 2” has no captions yet.");
  await expect(waiting).toBeVisible();
  await button(page, "Add them").click();
  await button(page, "Download model & transcribe").click();
  expect((await speech.asked()).excerpt?.duration).toBe(2);
  await speech.finish();
  await expect(toast(page)).toContainText(
    "Nobody was heard talking in “Trip 2”.",
  );
  await expect(dialog(page)).toHaveCount(0);
  await expect(waiting).toHaveCount(0);
  // Nothing has been changed that somebody could want back.
  await expect(button(page, "Undo")).toBeDisabled();
  const { parts, cues } = await backup(page);
  expect(parts?.map(({ speechless }) => speechless)).toEqual([
    ...[undefined, true, undefined],
  ]);
  expect(cues).toHaveLength(2);
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await button(page, "Transcript").click();
  await expect(caption(page, 2)).toHaveValue("At the sea");
  await expect(waiting).toHaveCount(0);

  // Whoever wants to know for sure can have all of them listened to.
  await fromMenu(page, "Replace all captions", "More for captions");
  await button(page, "Transcribe audio").click();
  await expect(button(page, "All 3 videos")).toHaveCount(0);
  await button(page, "Download model & transcribe").click();
  expect((await speech.asked()).excerpt).toBeUndefined();
  await speech.finish([
    [1, 3, "Hello again."],
    [6.5, 7.5, "In the park."],
  ]);
  await expect(toast(page)).toContainText("Added 2 captions.");
  // Now there is nothing in the last one, and nobody has missed it.
  const after = await backup(page);
  expect(lines(after)).toEqual([
    [1, 3, "Hello again."],
    [6.5, 7.5, "In the park."],
  ]);
  expect(after.parts?.map(({ speechless }) => speechless)).toEqual([
    ...[undefined, undefined, true],
  ]);
  await expect(page.getByText(/no captions yet/)).toHaveCount(0);
});

test("a video in which nobody is heard at all says what to do", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, []);
  await openTalk(page, testInfo, {}, RED);
  await button(page, "Add transcript").first().click();
  await button(page, "Transcribe audio").click();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  // It has to be read where somebody looks: in the dialog, and after it.
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Nobody was heard talking. Check the spoken language, try another speech model, or import a transcript.",
  );
  await button(page, "Close dialog").click();
  await expect(page.getByText(/^Nobody was heard talking/)).toBeVisible();
  await button(page, "Dismiss transcription error").click();
  await expect(page.getByText(/^Nobody was heard talking/)).toHaveCount(0);
});

test("all videos can be transcribed again instead", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, [
    [1, 2.5, "Good morning."],
    [6.5, 7.5, "In the park."],
    [9, 11, "At the sea."],
  ]);
  await openTrip(page, testInfo, TRIP, { cues: HELLO });
  await expect(
    page.getByText("“Trip 2” and “Trip 3” have no captions yet."),
  ).toBeVisible();
  await button(page, "Add them").click();
  await expect(button(page, "The 2 without captions")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "All 3 videos").click();
  await expect(dialog(page)).toContainText(
    "New captions take the place of the ones you have.",
  );
  await button(page, "Download model & transcribe").click();
  expect((await speech.asked()).excerpt).toBeUndefined();
  await speech.finish();
  await expect(toast(page)).toContainText("Added 3 captions.");
  expect(lines(await backup(page))).toEqual([
    [1, 2.5, "Good morning."],
    [6.5, 7.5, "In the park."],
    [9, 11, "At the sea."],
  ]);
});

test("looking for clips begins with what nobody has listened to", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, [
    [0.5, 3, "How did you get your first ten customers?"],
    [3.2, 6.6, "I walked into forty shops in one week."],
    [7.4, 8, "Um, okay."],
    [8.4, 10.8, "It was a bit of an adventure."],
  ]);
  await openTrip(
    page,
    testInfo,
    {
      "Talk.mp4": { ...RED, seconds: 12 },
      "Answers.mp4": { ...GREEN, seconds: 12 },
    },
    {
      cues: HELLO,
      clips: [{ id: "talk", title: "Talk", start: 0, end: 11.999 }],
    },
  );
  await page.getByRole("button", { name: "Find clips" }).first().click();
  const first = page.getByRole("checkbox", {
    name: /^Listen to “Answers” first/,
  });
  await expect(first).toBeChecked();
  await expect(page.getByLabel("Speech model", { exact: true })).toBeVisible();
  // It is only an offer.
  await first.uncheck();
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveCount(0);
  await expect(button(page, "Find my clips")).toBeVisible();
  await first.check();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("5");
  await page.getByLabel("Maximum length (seconds)").fill("11");
  await button(page, "Transcribe and find my clips").click();
  await expect(dialog(page)).toHaveCount(0);
  expect((await speech.asked()).excerpt?.stretches[0].from).toEqual({
    ...{ start: 12, end: 24 },
  });
  await speech.finish();
  await expect(button(page, "Clips 2")).toBeVisible();
  const { clips, cues } = await backup(page);
  expect(cues[0]).toEqual(HELLO[0]);
  expect(cues.length).toBeGreaterThan(4);
  for (const { start } of cues.slice(1)) expect(start).toBeGreaterThan(12);
  const found = clips.find(({ id }) => id !== "talk")!;
  expect(found.title).toBe("How did you get your first ten customers?");
  expect(found.start).toBeGreaterThanOrEqual(12);
});

const srt = (...lines: [string, string, string][]) =>
  lines
    .map(
      ([from, to, text], at) =>
        `${at + 1}\n00:00:${from},000 --> 00:00:${to},000\n${text}\n`,
    )
    .join("\n");

test("files with captions find the videos that they are called like", async ({
  page,
}, testInfo) => {
  await openTrip(page, testInfo, TRIP, {});
  const [first, third, second, unknown] = await captionFiles(testInfo, {
    "Trip 1.en.vtt": [
      "WEBVTT",
      "00:01.000 --> 00:02.000\n<v Anna>On the train.",
      "00:03.000 --> 00:05.000\n<v Ben>It is late.",
    ].join("\n\n"),
    "Trip 3.vtt": [
      "WEBVTT",
      "00:01.000 --> 00:03.000\n<v Ben>At the sea.",
      // The video is over by then.
      "00:09.000 --> 00:11.000\n<v Ben>Not in this video.",
    ].join("\n\n"),
    "captions.srt": srt(["00", "01", "In the park."]),
    "Holiday.srt": srt(["00", "01", "Somewhere else."]),
  });
  // Several at once, in any order, dropped anywhere on the window.
  await dropFiles(page, [third, first]);
  await expect(toast(page)).toContainText(
    "Added 3 captions to “Trip 1” and “Trip 3”, spoken by 2 people.",
  );
  await expect(dialog(page)).toHaveCount(0);
  const two = await backup(page);
  expect(lines(two)).toEqual([
    [1, 2, "On the train."],
    [3, 5, "It is late."],
    [9, 11, "At the sea."],
  ]);
  // Ben is the same person in both of them.
  expect(two.cues.map(({ speaker }) => speaker)).toEqual([0, 1, 1]);
  expect(two.speakers).toEqual([{ name: "Anna" }, { name: "Ben" }]);

  // One without a name is for the only one that has no captions yet.
  await fromMenu(page, "Add more captions", "More for captions");
  const whose = page.getByLabel("For which video");
  await expect(whose.locator("option:checked")).toHaveText("2 · Trip 2");
  await page.getByLabel("Import subtitle file").setInputFiles(second);
  await expect(toast(page)).toContainText("Added 1 caption to “Trip 2”.");
  expect(lines(await backup(page))[2]).toEqual([6, 7, "In the park."]);

  // Together, they have to say what they are for.
  await fromMenu(page, "Replace all captions", "More for captions");
  await page.getByLabel("Import subtitle file").setInputFiles([first, unknown]);
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Nobody can tell which video “Holiday.srt” is for. Give it the name of the video, or import it alone.",
  );
  // Somebody can also say it.
  await whose.selectOption({ label: "3 · Trip 3" });
  await page.getByLabel("Import subtitle file").setInputFiles(unknown);
  await expect(toast(page)).toContainText("Added 1 caption to “Trip 3”.");
  expect(lines(await backup(page))).toEqual([
    [1, 2, "On the train."],
    [3, 5, "It is late."],
    [6, 7, "In the park."],
    [8, 9, "Somewhere else."],
  ]);
});

for (const [device, viewport] of [
  ["a desktop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`captions for some videos are easy to add on ${device}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await openTrip(page, testInfo, TRIP, { cues: HELLO });
    if (device === "a phone")
      await page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name: "Clips" })
        .click();
    await button(page, "Add them").click();
    const go = button(page, "Download model & transcribe");
    await expect(button(page, "The 2 without captions")).toBeInViewport();
    for (const colors of ["light", "dark"] as const) {
      await showColors(page, colors);
      for (const tab of ["Import transcript", "Transcribe audio"]) {
        await button(page, tab).click();
        await expectAccessible(page, "dialog");
      }
    }
    await go.scrollIntoViewIfNeeded();
    await expect(go).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await button(page, "Close dialog").click();
    await showColors(page, "light");
    await expectAccessible(page, ".editor");
  });
