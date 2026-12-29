import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Clip, Cue, Project, Word } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { fakeSpeech, type Heard } from "./helpers/speech";
import { backup, openTalk } from "./helpers/talk";
import { fromMenu } from "./helpers/menu";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const link = (page: Page) =>
  button(page, "Write it in Latin letters (Hinglish)");
/** The choice below the spoken language. */
const wish = (page: Page) =>
  page.getByRole("checkbox", {
    name: /^Write it in Latin letters \(Hinglish\)/,
  });
const language = (page: Page) =>
  page.getByLabel("Spoken language", { exact: true });
/** What each caption in the list says. */
const captions = (page: Page) =>
  page
    .getByLabel(/^Caption \d+$/)
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value),
    );

const LINES: Heard = [
  [0, 2, "नमस्ते दोस्तों, स्वागत है।"],
  [2, 4, "क्या आपको पता है कि"],
  [4, 6, "न्यूयॉर्क में ५० लाख लोग हैं?"],
];
const HINDI = LINES.map(([, , text]) => text);
const LATIN = [
  "Namaste doston, swagat hai.",
  "Kya aapko pata hai ki",
  "New York mein 50 lakh log hain?",
];

/** Imports a video and opens the choice of a speech model for it. */
async function listen(page: Page) {
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await button(page, "Transcribe audio").click();
}

/** A talk in Hindi, with something made of every kind from its captions. */
async function openHindi(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) {
  const cues = LINES.map(([start, end, text], at): Cue => ({
    ...{ id: `cue-${at}`, start, end, text, speaker: at % 2 },
    ...(at === 2 && { keywords: ["न्यूयॉर्क"] }),
  }));
  await openTalk(page, testInfo, {
    cues,
    words: cues.flatMap(({ start, end, text, speaker }) =>
      text.split(" ").map((word, at, all): Word => {
        const each = (end - start) / all.length;
        const from = start + at * each;
        return { text: word, start: from, end: from + each * 0.9, speaker };
      }),
    ),
    speakers: [{ name: "राहुल" }, {}],
    clips: [
      {
        ...{
          id: "one",
          title: "न्यूयॉर्क में कितने लोग हैं",
          start: 0,
          end: 8,
        },
        headline: "क्या आपको पता है?",
        post: { title: "", caption: "देखो!", hashtags: ["न्यूयॉर्क", "city"] },
      },
    ] as Clip[],
    captionStyle: "clean",
    ...changes,
  });
  await button(page, "Transcript").click();
}

test("Hindi is written with the letters that somebody wants to have", async ({
  page,
}) => {
  const speech = await fakeSpeech(page, LINES);
  await page.goto("/");
  await listen(page);
  await expect(wish(page)).toHaveCount(0);
  await language(page).selectOption("hindi");
  await expect(wish(page)).not.toBeChecked();
  for (const theme of ["dark", "light"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, "dialog");
  }
  await wish(page).check();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(toast(page)).toContainText(
    "Added 3 captions, written in Latin letters. Review the timing before exporting.",
  );
  await expect.poll(() => captions(page)).toEqual(LATIN);
  await expect(link(page)).toHaveCount(0);

  // What was heard is only one step away, and so is the way back.
  await button(page, "Keep the Hindi letters").click();
  await expect.poll(() => captions(page)).toEqual(HINDI);
  await expect(link(page)).toBeVisible();
  await button(page, "Redo").click();
  await expect.poll(() => captions(page)).toEqual(LATIN);

  // Nobody has to choose that again for the next video.
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await button(page, "Transcript").click();
  await fromMenu(page, "Replace all captions", "More for captions");
  await button(page, "Transcribe audio").click();
  await expect(language(page)).toHaveValue("hindi");
  await expect(wish(page)).toBeChecked();
  await language(page).selectOption("english");
  await expect(wish(page)).toHaveCount(0);
});

test("whoever sees Hindi letters is asked whether others are better", async ({
  page,
}) => {
  const speech = await fakeSpeech(page, LINES);
  await page.goto("/");
  await listen(page);
  await language(page).selectOption("hindi");
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  const added = toast(page).filter({ hasText: "Added 3 captions." });
  await expect(added).toBeVisible();
  await expect.poll(() => captions(page)).toEqual(HINDI);
  await added
    .getByRole("button", { name: "Write them in Latin letters" })
    .click();
  await expect(toast(page)).toContainText(
    "Your captions are written in Latin letters now.",
  );
  await expect.poll(() => captions(page)).toEqual(LATIN);
  await button(page, "Always do that").click();
  await expect(toast(page)).toContainText(
    "New captions in Hindi get Latin letters from now on.",
  );
  await button(page, "Undo").click();
  await expect.poll(() => captions(page)).toEqual(HINDI);

  // That counts for captions from a file as well.
  await fromMenu(page, "Replace all captions", "More for captions");
  await page.getByLabel("Import subtitle file").setInputFiles({
    name: "talk.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(
      "1\n00:00:00,000 --> 00:00:02,000\nवीडियो को लाइक करो।\n\n2\n00:00:02,000 --> 00:00:04,000\nThank you!\n",
    ),
  });
  await expect(toast(page)).toContainText(
    "Added 2 captions, written in Latin letters.",
  );
  await expect
    .poll(() => captions(page))
    .toEqual(["Video ko like karo.", "Thank you!"]);
  await button(page, "Keep the Hindi letters").click();
  await expect
    .poll(() => captions(page))
    .toEqual(["वीडियो को लाइक करो।", "Thank you!"]);
});

test("titles, posts and names follow the letters of the captions", async ({
  page,
}, testInfo) => {
  await openHindi(page, testInfo);
  const before = await backup(page);
  await link(page).click();
  await expect(toast(page)).toContainText(
    "Your captions are written in Latin letters now.",
  );
  await expect.poll(() => captions(page)).toEqual(LATIN);
  const after = await backup(page);
  expect(
    after.cues.map(({ start, end, speaker }) => [start, end, speaker]),
  ).toEqual(
    before.cues.map(({ start, end, speaker }) => [start, end, speaker]),
  );
  expect(after.cues[2].keywords).toEqual(["new", "york"]);
  expect(after.words!.map(({ text }) => text).join(" ")).toBe(LATIN.join(" "));
  expect(after.speakers).toEqual([{ name: "Rahul" }, {}]);
  expect(after.clips).toMatchObject([
    {
      title: "New York mein kitne log hain",
      headline: "Kya aapko pata hai?",
      post: { title: "", caption: "Dekho!", hashtags: ["NewYork", "city"] },
    },
  ]);
  await button(page, "Take it back").click();
  await expect.poll(() => captions(page)).toEqual(HINDI);
  // A video is listened to at any time, which is no part of this.
  const own = { updatedAt: undefined, waveform: undefined };
  expect({ ...(await backup(page)), ...own }).toEqual({ ...before, ...own });
  await expect(button(page, "Undo")).toBeDisabled();

  // The command menu knows it by the word that others use for it.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search commands, clips and captions").fill("romanize");
  await page.keyboard.press("Enter");
  await expect.poll(() => captions(page)).toEqual(LATIN);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search commands, clips and captions").fill("romanize");
  await expect(page.getByRole("option", { name: /Hinglish/ })).toHaveCount(0);
});

test("a script says how somebody writes Hindi", async ({ page }) => {
  const speech = await fakeSpeech(page, LINES);
  await page.goto("/");
  await listen(page);
  await language(page).selectOption("hindi");
  await page.getByText("Follow a script", { exact: true }).click();
  // Not everybody spells the same words in the same way.
  await page
    .getByLabel("Script to follow")
    .fill(
      "Namaste dosto! Swagat hai. Kya apko pata hai ki New York me 50 lakh log hain?",
    );
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(toast(page)).toContainText("written like your script");
  const read = (await captions(page)).join(" ");
  expect(read).toContain("Namaste");
  expect(read).toContain("apko pata hai ki New York me 50 lakh log hain?");
  expect(read).not.toMatch(/[\u0900-\u097f]/);
  await button(page, "Keep what was heard").click();
  await expect
    .poll(async () => (await captions(page)).join(" "))
    .toBe(HINDI.join(" "));
});

test("captions and what was read can have different letters", async ({
  page,
}, testInfo) => {
  await openHindi(page, testInfo);
  await fromMenu(page, "Correct misheard words", "More for captions");
  const dialog = page.getByRole("dialog", { name: "Correct misheard words" });
  const more = button(page, "Write your captions in Latin letters, too");
  await expect(more).toHaveCount(0);
  await page.getByRole("textbox", { name: "Names and terms" }).fill("ClipRune");
  await expect(dialog).toContainText(
    "Your captions have Hindi letters, so names in Latin ones are not found in them.",
  );
  await button(page, "What was read").click();
  const text = page.getByRole("textbox", { name: "What was read" });
  await text.fill("Namaste doston! Swagat hai. Kya aapko pata hai?");
  await expect(dialog).toContainText(
    "Your captions have Hindi letters, but this text has Latin ones.",
  );
  await expect(dialog).not.toContainText("nothing in common");
  await expect(button(page, "Correct captions")).toBeDisabled();
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(dialog).toContainText("of what is said follows this text.");
  await expect.poll(() => captions(page)).toEqual(LATIN);

  // Everybody writes some words in another way, and this text knows how.
  await text.fill("Namaste dosto! Swagat hai. Kya aapko pta h?");
  for (const name of [
    "Write “dosto” instead of “doston”",
    "Write “pta” instead of “pata”",
  ])
    await expect(page.getByRole("checkbox", { name })).toBeChecked();
  await expect(dialog).not.toContainText("Said in other words");

  // Captions in Latin letters can follow a text in Hindi ones, too.
  await text.fill("नमस्ते दोस्तों! स्वागत है।\n\nक्या आपको पता है?");
  await expect(dialog).toContainText(
    /\d\d% of what is said follows this text. \S+ words? gets? its punctuation/,
  );
  await button(page, "Correct captions").click();
  await expect
    .poll(() => captions(page))
    .toEqual(["Namaste doston! Swagat hai.", ...LATIN.slice(1)]);
  await button(page, "Undo").click();
  await expect.poll(() => captions(page)).toEqual(LATIN);
  await button(page, "Undo").click();
  await expect.poll(() => captions(page)).toEqual(HINDI);
});

test("on a phone everything about the letters fits", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHindiOnPhone(page, testInfo);
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
  await expect(link(page)).toBeInViewport();
  expect(await fits()).toBe(true);
  await fromMenu(page, "Replace all captions", "More for captions");
  await button(page, "Transcribe audio").click();
  await language(page).selectOption("hindi");
  await expect(wish(page)).toBeVisible();
  expect(await fits()).toBe(true);
  await expectAccessible(page, "dialog");
  await button(page, "Close dialog").click();
  await link(page).click();
  await expect.poll(() => captions(page)).toEqual(LATIN);
  expect(await fits()).toBe(true);
});
async function openHindiOnPhone(page: Page, testInfo: TestInfo) {
  const cues = LINES.map(([start, end, text], at): Cue => ({
    ...{ id: `cue-${at}`, start, end, text },
  }));
  await openTalk(page, testInfo, { cues, captionStyle: "clean" });
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips", exact: true })
    .click();
  await button(page, "Transcript").click();
}
