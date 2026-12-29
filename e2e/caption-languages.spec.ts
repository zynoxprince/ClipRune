import fs from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Cue, Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { backup, openTalk } from "./helpers/talk";
import { askedTranslator, fakeTranslator } from "./helpers/translator";
import { fromMenu } from "./helpers/menu";

const LINES: [start: number, end: number, text: string][] = [
  [0, 1.5, "So you quit your job,"],
  [1.5, 3, "just like that?"],
  [3.2, 5, "Not quite. I saved first."],
  [6, 8, "My mother laughed."],
];
const SPANISH = {
  "So you quit your job, just like that?":
    "¿Así que dejaste tu trabajo, sin más?",
  "Not quite. I saved first.": "No exactamente. Primero ahorré.",
  "My mother laughed.": "Mi madre se rio.",
};
const IN_SPANISH = [
  "¿Así que dejaste tu trabajo,",
  "sin más?",
  "No exactamente. Primero ahorré.",
  "Mi madre se rio.",
];
const cues = (count = 0) =>
  LINES.map(([start, end, text], at): Cue => ({
    ...{ id: `cue-${at}`, start, end, text },
    ...(at < count && { translated: { Spanish: IN_SPANISH[at] } }),
  }));
/** A talk whose only clip has the first three captions. */
const open = (page: Page, testInfo: TestInfo, changes: Partial<Project> = {}) =>
  openTalk(page, testInfo, {
    cues: cues(),
    clips: [{ id: "clip", title: "A new job", start: 0, end: 5 }],
    ...{ captionStyle: "clean", accent: "#00ff00" },
    ...changes,
  });

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Translate captions" });
const toast = (page: Page, text: string) =>
  page.locator(".toast").filter({ hasText: text });
/** What a caption says in Spanish, where the transcript is. */
const spanish = (page: Page, number: number) =>
  page.getByLabel(`Caption ${number} in Spanish`, { exact: true });
const allSpanish = async (page: Page) =>
  page
    .getByLabel(/^Caption \d+ in Spanish$/)
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value),
    );
async function openTranslation(page: Page) {
  await button(page, "Transcript").click();
  await fromMenu(page, "Translate captions", "More for captions");
  await expect(dialog(page)).toBeVisible();
}
/** Presses a button that saves a file, and reads it. */
async function saved(page: Page, name: string, where = page.locator("body")) {
  const waiting = page.waitForEvent("download");
  await where.getByRole("button", { name, exact: true }).click();
  const file = await waiting;
  return {
    name: file.suggestedFilename(),
    text: await fs.readFile((await file.path())!, "utf8"),
  };
}
/** The lines of every caption in an SRT file. */
const captionsIn = (srt: string) =>
  srt
    .trim()
    .split("\n\n")
    .map((entry) => entry.split("\n").slice(2));
/** How many dots of the preview have the accent color. */
const accented = (page: Page) =>
  page.locator(".preview-canvas").evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const { data } = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
    let found = 0;
    for (let at = 0; at < data.length; at += 4)
      if (!data[at] && data[at + 1] === 255 && !data[at + 2]) found++;
    return found;
  });

test("the browser translates whole sentences, and both languages are seen", async ({
  page,
}, testInfo) => {
  await fakeTranslator(page, { says: SPANISH, isLoaded: false });
  await open(page, testInfo);
  await button(page, "Captions").click();
  await button(page, "Add a language").click();
  await expect(
    dialog(page).getByText("Free and private: your browser gets Spanish once"),
  ).toBeVisible();
  await expect(dialog(page).getByLabel("Your captions are in")).toHaveValue(
    "English",
  );
  await button(page, "Both languages").click();
  // Only what people get to see, so that it is done soon.
  await expect(dialog(page).getByText("3 of 4 captions.")).toBeVisible();
  await button(page, "Translate 3 captions").click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    toast(page, "Your captions are in two languages now, with Spanish below."),
  ).toBeVisible();
  expect(await askedTranslator(page)).toEqual(Object.keys(SPANISH).slice(0, 2));

  // Where they are written, what was said is above.
  await button(page, "Transcript").click();
  await expect(page.getByLabel("Language of the transcript")).toHaveValue(
    "Spanish",
  );
  expect(await allSpanish(page)).toEqual([...IN_SPANISH.slice(0, 3), ""]);
  await expect(page.getByText("1 caption has no Spanish yet.")).toBeVisible();

  // The second line has its own look.
  await page.getByLabel("Video playhead").fill("1");
  expect(await accented(page)).toBe(0);
  await page
    .getByRole("group", { name: "Color of the second line" })
    .getByRole("button", { name: "Accent" })
    .click();
  await expect.poll(() => accented(page)).toBeGreaterThan(50);
  const before = await accented(page);
  await page.getByLabel("Size of the second line").fill("100");
  await expect.poll(() => accented(page)).toBeGreaterThan(before * 1.5);

  // They can change places.
  await page.getByLabel("Captions in", { exact: true }).selectOption("Spanish");
  await expect(page.getByLabel("Below them")).toHaveValue("original");
  await button(page, "Export clip").click();
  const files = page.getByLabel("In which language");
  const both = await saved(page, "SRT captions");
  expect(both.name).toBe("A new job.srt");
  expect(captionsIn(both.text)).toEqual(
    LINES.slice(0, 3).map(([, , text], at) => [IN_SPANISH[at], text]),
  );
  await files.selectOption("As it was said");
  const original = await saved(page, "SRT captions");
  expect(original.name).toBe("A new job.en.srt");
  expect(captionsIn(original.text)).toEqual(
    LINES.slice(0, 3).map(([, , text]) => [text]),
  );
  await files.selectOption("Spanish");
  expect(await saved(page, "Text", page.getByRole("dialog"))).toEqual({
    name: "A new job.es.txt",
    text: `${IN_SPANISH.slice(0, 3).join(" ")}\n`,
  });
});

test("what is translated stays when somebody stops, and the rest can follow", async ({
  page,
}, testInfo) => {
  await fakeTranslator(page, { says: SPANISH, answers: 1 });
  await open(page, testInfo);
  await openTranslation(page);
  await expect(
    dialog(page).getByText("your browser translates by itself"),
  ).toBeVisible();
  await button(page, "Translate 3 captions").click();
  await expect(dialog(page).getByText(/^Translating… [1-9]\d%$/)).toBeVisible();
  // Closing it only stops what goes on, so that nobody loses anything.
  await button(page, "Close dialog").click();
  await expect(button(page, "Translate 1 caption")).toBeEnabled();
  await button(page, "Close dialog").click();
  await expect(dialog(page)).toBeHidden();
  expect(await allSpanish(page)).toEqual([...IN_SPANISH.slice(0, 2), "", ""]);
  const { captionLanguage, captionSecond, cues: kept } = await backup(page);
  expect([captionLanguage, captionSecond]).toEqual(["Spanish", "none"]);
  expect(kept.map(({ text }) => text)).toEqual(LINES.map(([, , text]) => text));

  // It leads back to the same language.
  await button(page, "Translate them").click();
  await expect(dialog(page).getByLabel("Translate into")).toHaveValue(
    "Spanish",
  );
  await dialog(page).getByLabel("Translate into").selectOption("Thai");
  await expect(
    dialog(page).getByText("Your browser cannot translate from English"),
  ).toBeVisible();
  await expect(button(page, "Translate 3 captions")).toBeDisabled();
});

test("any other translator helps by copy and paste, or with subtitles", async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, testInfo);
  await openTranslation(page);
  await button(page, "Copy and paste").click();
  await button(page, "Copy").click();
  await expect(button(page, "Copied")).toBeVisible();
  const [first, second, third] = Object.entries(SPANISH);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `${first[0]}\n${second[0]}`,
  );
  const pasted = dialog(page).getByLabel("Paste it in Spanish");
  const use = button(page, "Use this translation");
  await pasted.fill(first[1]);
  await expect(
    dialog(page).getByText("You copied 2 lines, and this has 1."),
  ).toBeVisible();
  await expect(use).toBeDisabled();
  await pasted.fill(`${first[1]}\n\n${second[1]}\n`);
  await use.click();
  await expect(dialog(page)).toBeHidden();
  await expect(toast(page, "Your captions are in Spanish now.")).toBeVisible();
  await expect
    .poll(() => allSpanish(page))
    .toEqual([...[...IN_SPANISH.slice(0, 3), ""]]);

  // Subtitles go to the captions at the same time, whoever has written them.
  await toast(page, "Your captions are in Spanish now.")
    .getByRole("button", { name: "Take it back" })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    LINES[0][2],
  );
  await fromMenu(page, "Translate captions", "More for captions");
  await dialog(page)
    .getByLabel("Subtitle file in Spanish")
    .setInputFiles({
      name: "español.srt",
      mimeType: "application/x-subrip",
      buffer: Buffer.from(
        `1\n00:00:00,000 --> 00:00:03,000\n${first[1]}\n\n2\n00:00:06,000 --> 00:00:08,000\n${third[1]}\n`,
      ),
    });
  await expect(
    dialog(page).getByText("These subtitles have a text for 3 captions."),
  ).toBeVisible();
  await use.click();
  await expect(button(page, "Copy")).toBeVisible();
  await expect(dialog(page).getByLabel("What to translate")).toHaveValue(
    second[0],
  );
  await button(page, "Close dialog").click();
  await expect
    .poll(() => allSpanish(page))
    .toEqual([...[IN_SPANISH[0], IN_SPANISH[1], "", IN_SPANISH[3]]]);
});

test("Hindi is written with Latin letters in any browser", async ({
  page,
}, testInfo) => {
  // Most browsers have no translator at all.
  await page.addInitScript(() =>
    Object.defineProperty(window, "Translator", { value: undefined }),
  );
  const hindi = [
    "तो तुमने नौकरी छोड़ दी,",
    "ऐसे ही अचानक?",
    "नहीं, पहले मैंने पैसे बचाए।",
    "मेरी माँ हँस पड़ीं।",
  ];
  await open(page, testInfo, {
    cues: cues().map((cue, at) => ({ ...cue, text: hindi[at] })),
  });
  await openTranslation(page);
  await button(page, "This device").click();
  await expect(
    dialog(page).getByText("This browser has no translator of its own."),
  ).toBeVisible();
  await button(page, "Copy and paste").click();
  // It needs none for that, so nobody has to know who can do it.
  await dialog(page).getByLabel("Translate into").selectOption("Hinglish");
  await expect(
    dialog(page).getByText("ClipRune writes Hindi with Latin letters"),
  ).toBeVisible();
  await button(page, "Both languages").click();
  await button(page, "Translate 3 captions").click();
  await expect(
    toast(page, "Your captions are in two languages now, with Hinglish below."),
  ).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  for (const [at, text] of [
    "Toh tumne naukri chhod di,",
    "aise hi achanak?",
    "Nahi, pehle maine paise bachaye.",
    "",
  ].entries())
    await expect(
      page.getByLabel(`Caption ${at + 1} in Hinglish`, { exact: true }),
    ).toHaveValue(text);
});

test("whoever knows the language writes, finds and replaces in it", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  await openTranslation(page);
  await dialog(page).getByLabel("Translate into").selectOption("Spanish");
  await button(page, "Copy and paste").click();
  await button(page, "Write it yourself").click();
  await expect(dialog(page)).toBeHidden();
  const language = page.getByLabel("Language of the transcript");
  await expect(language).toBeFocused();
  await expect(language).toHaveValue("Spanish");
  await expect(page.getByText("4 captions have no Spanish yet.")).toBeVisible();
  await expect(spanish(page, 1)).toHaveAttribute(
    "placeholder",
    "Not in Spanish yet",
  );
  await spanish(page, 3).fill("No quite. Primero ahorré.");
  await spanish(page, 4).fill("Mi madre se rio.");
  await expect(page.getByText("2 captions have no Spanish yet.")).toBeVisible();

  // Both languages can be searched, and only the one that is seen changes.
  await page.getByLabel("Search transcript").fill("quite");
  await expect(page.getByLabel(/^Caption \d+ in Spanish$/)).toHaveCount(1);
  await fromMenu(page, "Find and replace", "More for captions");
  await page.getByLabel("Replace with").fill("exactamente");
  await page.getByRole("button", { name: /^Replace (all|1)/ }).click();
  await expect(spanish(page, 3)).toHaveValue("No exactamente. Primero ahorré.");
  await expect(
    page
      .getByRole("region", { name: "Clips and transcript" })
      .getByText(LINES[2][2], { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search transcript").fill("madre");
  await expect(spanish(page, 4)).toBeVisible();
  await page.getByLabel("Search transcript").fill("");

  const waiting = page.waitForEvent("download");
  await fromMenu(page, "As SRT", "More for captions");
  const file = await waiting;
  const name = file.suggestedFilename();
  const text = await fs.readFile((await file.path())!, "utf8");
  expect(name).toBe("Two people.es.srt");
  expect(captionsIn(text)).toEqual([
    ...[[LINES[0][2]], [LINES[1][2]], [IN_SPANISH[2]], [IN_SPANISH[3]]],
  ]);

  await button(page, "Remove Spanish").click();
  await expect(language).toBeHidden();
  expect((await backup(page)).cues).toEqual(cues());
  await toast(page, "Spanish is gone from your captions.")
    .getByRole("button", { name: "Take it back" })
    .click();
  await language.selectOption("Spanish");
  await expect(spanish(page, 4)).toHaveValue("Mi madre se rio.");
});

test("one clip can have another language than the others", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, {
    cues: cues(3),
    clips: [
      { id: "clip", title: "A new job", start: 0, end: 5 },
      { id: "other", title: "At home", start: 5, end: 9 },
    ],
  });
  await button(page, "Captions").click();
  await button(page, "This clip").click();
  await page.getByLabel("Captions in", { exact: true }).selectOption("Spanish");
  await page.getByLabel("Below them").selectOption("As it was said");
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(page.getByLabel("Captions in", { exact: true })).toHaveValue(
    "original",
  );
  await expect(page.getByLabel("Below them")).toHaveValue("none");
  const { clips, ...project } = await backup(page);
  expect(clips.map(({ appearance }) => appearance)).toEqual([
    { captionLanguage: "Spanish", captionSecond: "original" },
    undefined,
  ]);
  expect(project.captionLanguage).toBeUndefined();

  // The command menu knows the languages, and what is said in them.
  await page.keyboard.press("ControlOrMeta+k");
  const menu = page.getByLabel("Search commands, clips and captions");
  await menu.fill("captions in spanish");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Captions in", { exact: true })).toHaveValue(
    "Spanish",
  );
  await page.keyboard.press("ControlOrMeta+k");
  await menu.fill("ahorré");
  await expect(page.getByRole("option", { name: IN_SPANISH[2] })).toBeVisible();
});

test("captions in two languages are for everybody, also on a phone", async ({
  page,
}, testInfo) => {
  await fakeTranslator(page, { says: SPANISH });
  await open(page, testInfo, { cues: cues(2), captionSecond: "Spanish" });
  await button(page, "Captions").click();
  await button(page, "Transcript").click();
  await page.getByLabel("Language of the transcript").selectOption("Spanish");
  for (const theme of ["light", "dark"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, ".editor");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips" })
    .click();
  await page.getByRole("button", { name: "Translate them" }).click();
  for (const way of ["This device", "AI", "Copy and paste"]) {
    await dialog(page).getByRole("button", { name: way, exact: true }).click();
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, "dialog");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  }
});
