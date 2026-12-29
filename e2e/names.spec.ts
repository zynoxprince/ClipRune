import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Clip, Cue, Project, Word } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { fakeSpeech } from "./helpers/speech";
import { backup, openTalk } from "./helpers/talk";
import { fromMenu } from "./helpers/menu";
import { captionCount } from "./helpers/captions";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Correct misheard words" });
const list = (page: Page) =>
  page.getByRole("textbox", { name: "Names and terms" });
const toast = (page: Page) => page.locator(".toast");
const caption = (page: Page, number: number) =>
  page.getByLabel(`Caption ${number}`, { exact: true });
/** The choice whether to write something as a name. */
const choice = (page: Page, said: string, name: string, times = 1) =>
  dialog(page).getByRole("checkbox", {
    name: `Write “${name}” instead of “${said}”${times > 1 ? `, ${times} times` : ""}`,
    exact: true,
  });
/** What each caption in the list says. */
const captions = (page: Page) =>
  page
    .getByLabel(/^Caption \d+$/)
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value),
    );

const LINES: [start: number, end: number, text: string][] = [
  [0, 2, "welcome to clip room today"],
  [2, 4, "the clip room runs in the cloud"],
  [4, 6, "mister win likes clip run"],
  [6, 8, "we love cooper netties and you"],
];
/** A video about things that no speech model has heard of. */
async function openMisheard(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) {
  const cues = LINES.map(([start, end, text], at): Cue => ({
    ...{ id: `cue-${at}`, start, end, text },
  }));
  await openTalk(page, testInfo, {
    cues,
    words: cues.flatMap(({ start, end, text }) =>
      text.split(" ").map((word, at, all): Word => {
        const each = (end - start) / all.length;
        return {
          text: word,
          start: start + at * each,
          end: start + (at + 1) * each,
        };
      }),
    ),
    clips: [
      {
        ...{ id: "one", title: "Why clip room is free", start: 0, end: 8 },
        headline: "clip room",
      },
      { id: "two", title: "What there is to do", start: 4, end: 8 },
    ] as Clip[],
    captionStyle: "clean",
    ...changes,
  });
  await button(page, "Transcript").click();
}

test("names are written right, and what may be one is a question", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo);
  await fromMenu(page, "Correct misheard words", "More for captions");
  await expect(button(page, "Names and terms")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog(page)).toContainText(
    "One on each line. They stay on this device.",
  );
  const correct = button(page, "Correct captions");
  await expect(correct).toBeDisabled();
  await list(page).fill("ClipRune\nClaude\nKubernetes");
  await expect(choice(page, "clip room", "ClipRune", 2)).toBeChecked();
  await expect(choice(page, "clip run", "ClipRune")).toBeChecked();
  await expect(choice(page, "cooper netties", "Kubernetes")).toBeChecked();
  const cloud = choice(page, "cloud", "Claude");
  await expect(cloud).not.toBeChecked();
  // What was typed is still there after a look at the other way.
  await button(page, "What was read").click();
  await page.getByLabel("What was read").fill("we love Kubernetes and me");
  await button(page, "Names and terms").click();
  await expect(list(page)).toHaveValue("ClipRune\nClaude\nKubernetes");
  await button(page, "What was read").click();
  await expect(page.getByLabel("What was read")).toHaveValue(/and me$/);
  await button(page, "Names and terms").click();

  await correct.click();
  await expect(toast(page)).toContainText(
    "Corrected 4 misheard words, also in the title or post of one clip.",
  );
  const corrected = [
    "welcome to ClipRune today",
    "the ClipRune runs in the cloud",
    "mister win likes ClipRune",
    "we love Kubernetes and you",
  ];
  expect(await captions(page)).toEqual(corrected);
  const { words, clips, script } = await backup(page);
  expect(words!.map(({ text }) => text).join(" ")).toBe(corrected.join(" "));
  expect(clips[0]).toMatchObject({
    title: "Why ClipRune is free",
    headline: "ClipRune",
  });
  // Names belong to all videos, so this one does not keep them.
  expect(script).toBeUndefined();

  // The answer about the cloud is remembered, and can be another one.
  await fromMenu(page, "Correct misheard words", "More for captions");
  const others = dialog(page).getByRole("region", { name: "Something else" });
  await expect(others.getByRole("checkbox")).toHaveCount(2);
  await expect(cloud).not.toBeChecked();
  await expect(correct).toBeDisabled();
  await cloud.check();
  await correct.click();
  await expect(caption(page, 2)).toHaveValue("the ClipRune runs in the Claude");
  await button(page, "Take it back").click();
  await expect(caption(page, 2)).toHaveValue("the ClipRune runs in the cloud");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search commands, clips and captions").fill("glossary");
  await page.keyboard.press("Enter");
  await expect(cloud).toBeChecked();
  // Not for good, though.
  await cloud.uncheck();
  await button(page, "None of these are names").click();
  await expect(toast(page)).toContainText(
    "These words are left alone from now on.",
  );
  await fromMenu(page, "Correct misheard words", "More for captions");
  await expect(others.getByRole("checkbox")).toHaveCount(2);
  await expect(cloud).not.toBeChecked();
});

test("every new video gets the names right", async ({ page }) => {
  const speech = await fakeSpeech(page, [
    [0, 1, "clip rune is in the cloud"],
    [1, 2, "clip rune is free for all of you."],
  ]);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await button(page, "Transcript").click();
  await button(page, "Add transcript").first().click();
  await button(page, "Transcribe audio").click();
  await page.getByText("Names and terms", { exact: true }).click();
  await list(page).fill("Claude, ClipRune");
  await page.getByText("Names and terms · 2").click();
  await expect(list(page)).toBeHidden();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(toast(page)).toContainText(
    "Added 3 captions, with “ClipRune” written right. One word may be a name from your list.",
  );
  const right = [
    "ClipRune is in the cloud",
    "ClipRune is free for all",
    "of you.",
  ];
  await expect.poll(() => captions(page)).toEqual(right);

  await button(page, "Have a look").click();
  await expect(choice(page, "cloud", "Claude")).not.toBeChecked();
  await button(page, "None of these are names").click();
  await expect(toast(page)).toContainText(
    "These words are left alone from now on.",
  );
  expect(await captions(page)).toEqual(right);

  // What was heard is one step back.
  await button(page, "Undo").click();
  await expect(caption(page, 1)).toHaveValue("clip rune is in the cloud");
  await button(page, "Undo").click();
  await expect(captionCount(page, 0)).toBeVisible();

  // Files with captions come from speech models as well.
  await button(page, "Add transcript").first().click();
  await page
    .getByLabel("Or paste a transcript")
    .fill("1\n00:00:00,000 --> 00:00:01,000\nclip rune is in the cloud");
  await button(page, "Use transcript").click();
  await expect(toast(page)).toContainText(
    "Added 1 caption, with “ClipRune” written right.",
  );
  await expect(button(page, "Have a look")).toHaveCount(0);
  await button(page, "Keep what was heard").click();
  await expect(caption(page, 1)).toHaveValue("clip rune is in the cloud");
});

test("what somebody corrects by hand can be right everywhere", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo);
  // Another wording is nothing that was misheard.
  await caption(page, 4).fill("we like cooper netties and you");
  await caption(page, 3).focus();
  await expect(toast(page)).toHaveCount(0);

  await caption(page, 1).fill("welcome to ClipRune today");
  await expect(toast(page)).toHaveCount(0);
  await caption(page, 3).focus();
  await expect(toast(page)).toContainText(
    "“clip room” and the like were heard 2 more times.",
  );
  // It is still offered after something else has changed.
  await caption(page, 4).fill("we like cooper netties and me");
  await button(page, "Correct these, too").click();
  await expect(toast(page)).toContainText(
    "Wrote “ClipRune” 2 more times, also in the title or post of one clip.",
  );
  const all = [
    "welcome to ClipRune today",
    "the ClipRune runs in the cloud",
    "mister win likes ClipRune",
    "we like cooper netties and me",
  ];
  expect(await captions(page)).toEqual(all);
  // It is one step, apart from what was typed before it.
  await button(page, "Take it back").click();
  await expect(caption(page, 2)).toHaveValue(LINES[1][2]);
  await expect(caption(page, 1)).toHaveValue("welcome to ClipRune today");
  await button(page, "Redo").click();
  await expect.poll(() => captions(page)).toEqual(all);
  // Only what has changed since then is a correction.
  await caption(page, 1).focus();
  await caption(page, 2).focus();
  await expect(toast(page)).toHaveCount(0);

  await caption(page, 3).fill("mister Nguyen likes ClipRune");
  await caption(page, 4).focus();
  await expect(toast(page)).toContainText(
    "“Nguyen” can be right in other videos, too.",
  );
  await button(page, "Remember it").click();
  await expect(toast(page)).toContainText(
    "“Nguyen” is on your list of names now.",
  );
  await button(page, "See the list").click();
  await expect(list(page)).toHaveValue("Nguyen");
  await expect(dialog(page)).toContainText(
    "Nothing else in your captions sounds like one of them.",
  );
  await button(page, "Close dialog").click();

  // Once it is known, there is nothing to say about it anymore.
  for (const name of ["win", "Nguyen", "win"]) {
    await caption(page, 3).fill(`mister ${name} likes ClipRune`);
    await caption(page, 4).focus();
    await expect(toast(page)).toHaveCount(0);
  }
  await fromMenu(page, "Correct misheard words", "More for captions");
  await expect(choice(page, "win", "Nguyen")).toBeChecked();
  await button(page, "Correct captions").click();
  await expect(caption(page, 3)).toHaveValue("mister Nguyen likes ClipRune");
});

test("a title gets what was corrected in the captions", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo, {
    clips: ["Why cooper netties?", "Hello", "Cooper netties, again"].map(
      (title, at) => ({ id: `clip-${at}`, title, start: 0, end: 8 }) as Clip,
    ),
  });
  await caption(page, 4).fill("we love Kubernetes and you");
  await caption(page, 3).focus();
  await expect(toast(page)).toContainText(
    "“cooper netties” is also in the titles and posts of 2 clips.",
  );
  await button(page, "Correct these, too").click();
  await expect(toast(page)).toContainText(
    "Wrote “Kubernetes” in the titles and posts of 2 clips, too.",
  );
  const titles = async () => (await backup(page)).clips.map((it) => it.title);
  expect(await titles()).toEqual([
    "Why Kubernetes?",
    "Hello",
    "Kubernetes, again",
  ]);
  // The caption stays corrected, as that was another step.
  await button(page, "Undo").click();
  expect(await titles()).toContain("Why cooper netties?");
  await expect(caption(page, 4)).toHaveValue("we love Kubernetes and you");
});

test("words that are found stay where they are while they are corrected", async ({
  page,
}, testInfo) => {
  await openMisheard(page, testInfo);
  const search = page.getByLabel("Search transcript");
  await search.fill("clip room");
  await expect(page.getByLabel(/^Caption \d+$/)).toHaveCount(2);
  await caption(page, 2).fill("the ClipRune runs in the cloud");
  await expect(caption(page, 2)).toBeFocused();
  await caption(page, 1).focus();
  await expect(page.getByLabel(/^Caption \d+$/)).toHaveCount(2);
  await expect(button(page, "Correct these, too")).toBeVisible();
  await search.fill("clip roo");
  await expect(page.getByLabel(/^Caption \d+$/)).toHaveCount(1);

  // Replacing all of them leaves the titles, which can be corrected as well.
  await search.fill("clip room");
  await fromMenu(page, "Find and replace", "More for captions");
  await page.getByLabel("Replace with").fill("ClipRune");
  await button(page, "Replace all 1").click();
  await expect(toast(page)).toContainText(
    "Replaced 1 match. “clip room” and the like were heard once more.",
  );
  await button(page, "Correct that, too").click();
  await expect(toast(page)).toContainText(
    "Wrote “ClipRune” once more, also in the title or post of one clip.",
  );
  await button(page, "Remember it for other videos").click();
  await expect(toast(page)).toContainText("is on your list of names now.");
  expect((await backup(page)).clips[0].title).toBe("Why ClipRune is free");

  // Any other words are only replaced.
  await search.fill("today");
  await page.getByLabel("Replace with").fill("everybody");
  await button(page, "Replace all 1").click();
  await expect(toast(page)).toHaveText("Replaced 1 match. Undo to go back.");
});

for (const [name, viewport] of [
  ["a desktop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test.describe(`on ${name}`, () => {
    test.use({ viewport });

    test("names are clear in the light and in the dark", async ({
      page,
    }, testInfo) => {
      await openTalk(page, testInfo, {
        cues: LINES.map(([start, end, text], at) => ({
          ...{ id: `cue-${at}`, start, end, text },
        })),
      });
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
      await fromMenu(page, "Correct misheard words", "More for captions");
      await list(page).fill("ClipRune\nClaude\nKubernetes");
      await expect(choice(page, "clip run", "ClipRune")).toBeVisible();
      // The button is in reach, however long the list is.
      await expect(button(page, "Correct captions")).toBeInViewport({
        ratio: 1,
      });
      await check("dialog");
      await list(page).fill("");
      await button(page, "Close dialog").click();

      await caption(page, 1).fill("welcome to ClipRune today");
      await caption(page, 2).focus();
      await button(page, "Correct these, too").click();
      // Both choices are there in full, next to each other.
      for (const choice of ["Remember it for other videos", "Take it back"])
        await expect(button(page, choice)).toBeInViewport({ ratio: 1 });
      await check(".toast");

      await fromMenu(page, "Replace all captions", "More for captions");
      await button(page, "Transcribe audio").click();
      await expect(button(page, "Download model & transcribe")).toBeInViewport({
        ratio: 1,
      });
      await page.getByText("Names and terms", { exact: true }).click();
      await expect(list(page)).toBeVisible();
      await check("dialog");
    });
  });
