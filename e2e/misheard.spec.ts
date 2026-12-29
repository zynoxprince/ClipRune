import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Clip, Cue, Project, Word } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { fakeSpeech } from "./helpers/speech";
import { backup, openTalk } from "./helpers/talk";
import { fromMenu } from "./helpers/menu";
import { captionCount } from "./helpers/captions";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
/** Compares captions with a text. That is where it begins if there is one. */
async function openText(page: Page) {
  await fromMenu(page, "Correct misheard words", "More for captions");
  await button(page, "What was read").click();
}
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Correct misheard words" });
const text = (page: Page) => page.getByLabel("What was read");
const toast = (page: Page) => page.locator(".toast");
/** The choice whether to write something in another way. */
const choice = (page: Page, said: string, written: string) =>
  dialog(page).getByRole("checkbox", {
    name: `Write “${written}” instead of “${said}”`,
  });
/** What each caption in the list says. */
const captions = (page: Page) =>
  page
    .getByLabel(/^Caption \d+$/)
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value),
    );

const LINES: [start: number, end: number, text: string][] = [
  [0, 2, "welcome to clip rune today"],
  [2, 4, "I teach you how to deploy it"],
  [4, 6, "on cooper netties you can do that with"],
  [6, 8, "clip rune and there dog likes it"],
];
const SCRIPT = `Welcome to ClipRune! Today, I show you how to deploy it on Kubernetes.
You can't do that with ClipRune, and their dog likes it.`;
/** A video whose captions have names that no speech model knows. */
function misheard(changes: Partial<Project> = {}): Partial<Project> {
  const cues = LINES.map(([start, end, text], at): Cue => ({
    id: `cue-${at}`,
    start,
    end,
    text,
  }));
  return {
    cues,
    words: cues.flatMap(({ start, end, text }) =>
      text.split(" ").map((word, at, all): Word => {
        const each = (end - start) / all.length;
        const from = start + at * each;
        return { text: word, start: from, end: from + each * 0.9 };
      }),
    ),
    clips: [
      {
        ...{ id: "one", title: "Why clip rune is free", start: 0, end: 8 },
        headline: "clip rune",
        post: { title: "", caption: "Try clip rune!", hashtags: ["cliprune"] },
      },
      { id: "two", title: "What there is to do", start: 4, end: 8 },
    ] as Clip[],
    captionStyle: "clean",
    ...changes,
  };
}
async function openMisheard(
  page: Page,
  testInfo: Parameters<typeof openTalk>[1],
  changes?: Partial<Project>,
) {
  await openTalk(page, testInfo, misheard(changes));
  await button(page, "Transcript").click();
}

test("captions get the names, signs and spelling of what was read", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo);
  const heard = await captions(page);
  await openText(page);
  await expect(dialog(page)).toContainText("It stays on this device.");
  const correct = button(page, "Correct captions");
  await expect(correct).toBeDisabled();
  await text(page).fill(SCRIPT);
  await expect(dialog(page)).toContainText(
    "93% of what is said follows this text. 4 words get its punctuation and capital letters.",
  );

  // What sounds the same is corrected, and everything else is a question.
  const name = dialog(page).getByRole("checkbox", {
    name: "Write “ClipRune” instead of “clip rune”, 2 times",
  });
  await expect(name).toBeChecked();
  await expect(choice(page, "cooper netties", "Kubernetes")).toBeChecked();
  await expect(choice(page, "there", "their")).toBeChecked();
  const teach = choice(page, "teach", "show");
  const can = choice(page, "can", "can't");
  await expect(teach).not.toBeChecked();
  await expect(can).not.toBeChecked();
  // One tick for all of them, and one that says that it is only some.
  const others = dialog(page).getByRole("checkbox", {
    name: /^Said in other words · 2/,
  });
  await others.check();
  await expect(can).toBeChecked();
  await can.uncheck();
  expect(
    await others.evaluate((input) => (input as HTMLInputElement).indeterminate),
  ).toBe(true);
  await choice(page, "there", "their").uncheck();

  await correct.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(toast(page)).toContainText(
    "Corrected 4 misheard words, also in the title or post of one clip.",
  );
  expect(await captions(page)).toEqual([
    "Welcome to ClipRune! Today,",
    "I show you how to deploy it",
    "on Kubernetes. You can do that with",
    "ClipRune, and there dog likes it.",
  ]);
  const { words, script, clips } = await backup(page);
  expect(words!.map(({ text }) => text).join(" ")).toBe(
    (await captions(page)).join(" "),
  );
  expect(words![2]).toMatchObject({ text: "ClipRune!", start: 0.8 });
  expect(words![2].end).toBeCloseTo(1.56);
  expect(script).toBe(SCRIPT);
  expect(clips).toMatchObject([
    {
      title: "Why ClipRune is free",
      headline: "ClipRune",
      post: { caption: "Try ClipRune!", hashtags: ["cliprune"] },
    },
    { title: "What there is to do" },
  ]);

  // It is one step, after which the text is still there to decide again.
  await button(page, "Take it back").click();
  await expect.poll(() => captions(page)).toEqual(heard);
  await expect(button(page, "Undo")).toBeDisabled();
  await button(page, "Clips 2").click();
  await expect(page.getByText("Why clip rune is free").first()).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await page
    .getByLabel("Search commands, clips and captions")
    .fill("wrong names");
  await page.keyboard.press("Enter");
  await expect(text(page)).toHaveValue(SCRIPT);
  await expect(name).toBeChecked();
});

test("a place can be heard before somebody decides", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo, { script: SCRIPT });
  await fromMenu(page, "Correct misheard words", "More for captions");
  await button(page, "Hear “can” at 00:05.0").click();
  const stop = button(page, "Stop “can” at 00:05.0");
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toHaveCount(0);
  const video = page.locator(".source-video");
  const now = () =>
    video.evaluate((element) => (element as HTMLVideoElement).currentTime);
  expect(await now()).toBeGreaterThan(4);
  // It ends by itself, a moment after the word.
  await button(page, "Hear “can” at 00:05.0").click();
  await expect(stop).toBeVisible();
  await expect(stop).toHaveCount(0);
  expect(await now()).toBeGreaterThan(5.5);
  expect(await now()).toBeLessThan(6.6);
  await button(page, "Hear “teach” at 00:02.2").click();
  await button(page, "Close dialog").click();
  await expect(button(page, "Play")).toBeVisible();
});

test("the dialog says why there is nothing to correct", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo);
  await openText(page);
  const correct = button(page, "Correct captions");
  for (const [read, answer] of [
    [
      "Bienvenue à tous, je vous montre comment faire du pain.",
      "nothing in common with this text",
    ],
    ["今天我们来看一下剪辑工具。", "Languages without spaces between words"],
    [
      LINES.map(([, , line]) => line).join(" "),
      "Your captions are written like this text already.",
    ],
  ]) {
    await text(page).fill(read);
    await expect(dialog(page)).toContainText(answer);
    await expect(correct).toBeDisabled();
  }
  // Signs alone are worth it, too.
  await text(page).fill("Welcome to clip rune: today, I teach you.");
  await expect(dialog(page)).toContainText("3 words get its punctuation");
  await correct.click();
  await expect(toast(page)).toContainText(
    "Your captions have the punctuation of this text now.",
  );
  expect((await captions(page)).slice(0, 2)).toEqual([
    "Welcome to clip rune: today,",
    "I teach you how to deploy it",
  ]);
});

const HEARD: [number, number, string][] = [
  [0, 1, "nobody tells you this clip"],
  [1, 2, "rune is free and there is no catch at all"],
];

test("a pasted text gets its times from the voice", async ({ page }) => {
  const speech = await fakeSpeech(page, HEARD);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  const listen = button(page, "Time it by the voice");
  await expect(listen).toHaveCount(0);
  await page
    .getByLabel("Or paste a transcript")
    .fill("1\n00:00:00,000 --> 00:00:01,000\nThis has times already");
  await expect(listen).toHaveCount(0);
  await page
    .getByLabel("Or paste a transcript")
    .fill("Nobody tells you this: ClipRune is free. And there is no catch!");
  await listen.click();
  await expect(page.getByText("Follow a script · 12 words")).toBeFocused();
  await expect(page.getByLabel("Script to follow")).toHaveValue(/^Nobody/);
  await page.getByLabel("Speech model", { exact: true }).selectOption("tiny");
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(toast(page)).toContainText(
    "Added 4 captions, with one misheard word corrected by your script.",
  );
  await expect
    .poll(() => captions(page))
    .toEqual([
      "Nobody tells you this: ClipRune is",
      "free.",
      "And there is no catch at",
      "all",
    ]);

  // Taking it back leaves what was heard, and the script for another time.
  await button(page, "Keep what was heard").click();
  await expect
    .poll(() => captions(page))
    .toEqual([
      "nobody tells you this clip rune",
      "is free and there is no",
      "catch at all",
    ]);
  await fromMenu(page, "Correct misheard words", "More for captions");
  await expect(text(page)).toHaveValue(/^Nobody tells you this: ClipRune/);
  await expect(choice(page, "clip rune", "ClipRune")).toBeChecked();
  await button(page, "Close dialog").click();
  await button(page, "Undo").click();
  await expect(captionCount(page, 0)).toBeVisible();
  await expect(button(page, "Undo")).toBeDisabled();
  await button(page, "Redo").click();
  await button(page, "Redo").click();
  expect((await captions(page))[0]).toBe("Nobody tells you this: ClipRune is");
});

test("a cloud model listens to somebody who reads a script", async ({
  page,
}, testInfo) => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("https://openrouter.ai/**", async (route) => {
    await held;
    const words = LINES.flatMap(([start, end, text], line) =>
      text.split(" ").map((word, at, all) => ({
        ...{ word, speaker: line === 1 ? 1 : 0 },
        start: start + ((end - start) * at) / all.length,
        end: start + ((end - start) * (at + 1)) / all.length,
      })),
    );
    await route.fulfill({ json: { text: "", words } });
  });
  await openTalk(page, testInfo, { script: SCRIPT });
  await fromMenu(page, "AI settings");
  await page.getByLabel("OpenRouter API key").fill("sk-test");
  await button(page, "Save settings").click();
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await button(page, "Transcribe audio").click();
  // The script of a recording is known already, and can be another one.
  const summary = page.getByText("Follow a script · 24 words");
  await expect(page.getByLabel("Script to follow")).toBeHidden();
  await summary.click();
  await expect(page.getByLabel("Script to follow")).toHaveValue(SCRIPT);
  await page
    .getByLabel("Speech model", { exact: true })
    .selectOption("scribe-v2");
  await button(page, "Transcribe with Scribe v2").click();
  await button(page, "Close dialog").click();
  await expect(page.getByText("Transcribing in the cloud")).toBeVisible();
  answer();
  await expect(toast(page)).toContainText(
    ", spoken by 2 people, with 4 misheard words corrected by your script.",
  );
  expect((await captions(page)).slice(0, 3)).toEqual([
    "Welcome to ClipRune!",
    "Today,",
    "I teach you how to deploy",
  ]);
  expect((await backup(page)).words).toContainEqual(
    expect.objectContaining({ text: "Kubernetes.", speaker: 0 }),
  );
});

test("a long list begins with the words that come first", async ({
  page,
}, testInfo) => {
  const days = Array.from({ length: 70 }, (_, day) => day + 1);
  const say = (sold: number) => (day: number) =>
    `On day ${day} we sold ${sold + day} loaves of bread.`;
  await openMisheard(page, testInfo, {
    cues: days.map((day) => ({
      id: `day-${day}`,
      start: day * 0.15,
      end: day * 0.15 + 0.15,
      text: say(100)(day),
    })),
    words: undefined,
    script: days.map(say(300)).join(" "),
  });
  await fromMenu(page, "Correct misheard words", "More for captions");
  const rows = dialog(page).getByRole("listitem");
  await expect(rows).toHaveCount(60);
  await expect(rows.first()).toContainText(
    "1 we sold 101 301 loaves of bread.",
  );
  await button(page, "Show 10 more").click();
  await expect(rows).toHaveCount(70);
  await expect(rows.last()).toContainText("sold 170 370 loaves");
  await expect(button(page, "Correct captions")).toBeDisabled();
  await dialog(page)
    .getByRole("checkbox", { name: /^Said in other words · 70/ })
    .check();
  await button(page, "Correct captions").click();
  await expect(toast(page)).toContainText("Corrected 70 misheard words.");
  expect((await backup(page)).cues.at(-1)!.text).toBe(say(300)(70));
});

for (const [name, viewport] of [
  ["a desktop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test.describe(`on ${name}`, () => {
    test.use({ viewport });

    test("the dialogs are clear in the light and in the dark", async ({
      page,
    }, testInfo) => {
      await openTalk(page, testInfo, misheard({ script: SCRIPT }));
      if (viewport.width < 500)
        await page
          .getByRole("navigation", { name: "Editor sections" })
          .getByRole("button", { name: "Clips" })
          .click();
      await button(page, "Transcript").click();
      const check = async (part: string) => {
        for (const theme of ["dark", "light"] as const) {
          await showColors(page, theme);
          await expectAccessible(page, part);
        }
        const wide = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        expect(wide).toBeLessThanOrEqual(0);
      };
      await expect(button(page, "More for captions")).toBeInViewport({
        ratio: 1,
      });
      await check(".editor");
      await fromMenu(page, "Correct misheard words", "More for captions");
      await expect(choice(page, "can", "can't")).toBeVisible();
      await check("dialog");
      await button(page, "Close dialog").click();

      await fromMenu(page, "Replace all captions", "More for captions");
      await page.getByLabel("Or paste a transcript").fill(SCRIPT);
      await expect(button(page, "Use transcript")).toBeInViewport({ ratio: 1 });
      await check("dialog");
      await button(page, "Time it by the voice").click();
      await expect(page.getByLabel("Script to follow")).toBeVisible();
      await check("dialog");
      await page.getByText("Follow a script · 24 words").click();
      await page
        .getByLabel("Speech model", { exact: true })
        .selectOption("tiny");
      await expect(button(page, "Download model & transcribe")).toBeInViewport({
        ratio: 1,
      });
    });
  });
