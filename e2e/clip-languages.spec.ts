import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import type { Clip, Cue, Project, TextOverlay } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { backup, openTalk } from "./helpers/talk";
import {
  askedTranslator,
  fakeTranslator,
  translateTheRest,
} from "./helpers/translator";
import { fromMenu } from "./helpers/menu";

const CUES: Cue[] = [
  { id: "laughed", start: 0, end: 2, text: "My mother laughed." },
  { id: "saved", start: 3, end: 5, text: "Not quite. I saved first." },
  { id: "best", start: 6, end: 8, text: "That was the best day." },
];
const text = (id: string, says: string, y: number): TextOverlay => ({
  ...{ id, text: says, start: 0, end: 5, x: 50, y, size: 6 },
  ...{ style: "box", color: "accent" },
});
const BAKERY: Clip = {
  ...{ id: "bakery", title: "Bakery", start: 0, end: 5 },
  headline: "She quit her job\nto bake bread",
  texts: [text("note", "Sold out by nine", 85), text("fire", "🔥", 40)],
  post: {
    title: "She quit her job",
    caption: "Her mother laughed.\n\nWould you do it?",
    hashtags: ["bakery", "smallshops"],
  },
};
const BEST: Clip = { id: "best", title: "The best day", start: 5, end: 9 };
/** By what a translator is asked, in this order. */
const SPANISH = {
  "She quit her job to bake bread": "Dejó su trabajo para hacer pan",
  "Sold out by nine": "Agotado a las nueve",
  "She quit her job": "Dejó su trabajo",
  "Her mother laughed.": "Su madre se rio.",
  "Would you do it?": "¿Lo harías tú?",
  "#bakery #smallshops": "#panadería #tiendas pequeñas",
  "My mother laughed.": "Mi madre se rio.",
  "Not quite. I saved first.": "No exactamente. Primero ahorré.",
  "That was the best day.": "Fue el mejor día.",
};
const WORDS: Clip["translated"] = {
  Spanish: {
    headline: "Dejó su trabajo\npara hacer pan",
    texts: { note: "Agotado a las nueve" },
    post: {
      title: "Dejó su trabajo",
      caption: "Su madre se rio.\n\n¿Lo harías tú?",
      hashtags: ["panadería", "tiendaspequeñas"],
    },
  },
};
const inSpanish = (count = CUES.length) =>
  CUES.map((cue, at) =>
    at < count
      ? {
          ...cue,
          translated: { Spanish: SPANISH[cue.text as keyof typeof SPANISH] },
        }
      : cue,
  );

const open = (page: Page, testInfo: TestInfo, changes: Partial<Project> = {}) =>
  openTalk(page, testInfo, { cues: CUES, clips: [BAKERY, BEST], ...changes });
/** The same talk, once all of it is in Spanish, too. */
const openTranslated = (
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) =>
  open(page, testInfo, {
    cues: inSpanish(),
    clips: [{ ...BAKERY, translated: WORDS }, BEST],
    captionLanguage: "Spanish",
    ...changes,
  });

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const tool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page, text: string) =>
  page.locator(".toast").filter({ hasText: text });
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });
const list = (page: Page) =>
  page.getByRole("list", { name: "Text in this clip" });
/** The same text on the timeline. */
const block = (page: Page, name: string) =>
  page.getByTitle(`${name}: drag to move, click to change`, { exact: true });
const languages = (page: Page) =>
  dialog(page).getByRole("group", { name: "Languages" });

test("a title, texts and a post get another language along with captions", async ({
  page,
}, testInfo) => {
  await fakeTranslator(page, { says: SPANISH });
  await open(page, testInfo);
  // Nobody has to choose between languages as long as there is only one.
  await tool(page, "Text");
  await expect(field(page, "Titles and texts in")).toBeHidden();
  await tool(page, "Post");
  await expect(field(page, "Post in")).toBeHidden();
  await button(page, "Add a language").click();
  await expect(
    dialog(page).getByLabel("Titles, texts and posts, too"),
  ).toBeChecked();
  await button(page, "Translate 3 captions and 3 texts").click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    toast(page, "Your captions and texts are in Spanish now."),
  ).toBeVisible();
  expect(await askedTranslator(page)).toEqual(Object.keys(SPANISH));

  // What was written first is above every field.
  await expect(field(page, "Post in")).toHaveValue("Spanish");
  await expect(field(page, "Post title")).toHaveValue("Dejó su trabajo");
  await expect(field(page, "Post caption")).toHaveValue(
    "Su madre se rio.\n\n¿Lo harías tú?",
  );
  await expect(field(page, "Hashtags")).toHaveValue(
    "#panadería #tiendaspequeñas",
  );
  await expect(
    page.getByText("She quit her job", { exact: true }),
  ).toBeVisible();
  await expect(block(page, "Agotado a las nueve")).toBeVisible();

  // A post can be read in another language than the video has.
  await field(page, "Post in").selectOption("original");
  await expect(field(page, "Post title")).toHaveValue("She quit her job");
  await expect(block(page, "Agotado a las nueve")).toBeVisible();

  await tool(page, "Text");
  await expect(
    list(page).getByRole("button", { name: /^Dejó su trabajo para hacer pan/ }),
  ).toBeVisible();
  await expect(field(page, "On-screen title")).toHaveValue(
    "Dejó su trabajo\npara hacer pan",
  );
  const { clips } = await backup(page);
  expect(clips).toEqual([{ ...BAKERY, translated: WORDS }, BEST]);

  // All of it was one step.
  await button(page, "Undo").click();
  await expect(field(page, "On-screen title")).toHaveValue(BAKERY.headline!);
  await expect(block(page, "Sold out by nine")).toBeVisible();
  await button(page, "Redo").click();
  await expect(block(page, "Agotado a las nueve")).toBeVisible();

  // …and it goes in one step as well.
  await button(page, "Transcript").click();
  await button(page, "Remove Spanish").click();
  await expect(
    toast(page, "Spanish is gone from your captions and clips."),
  ).toBeVisible();
  await expect(block(page, "Sold out by nine")).toBeVisible();
  const { clips: left, cues } = await backup(page);
  expect(left).toEqual([BAKERY, BEST]);
  expect(cues).toEqual(CUES);
});

test("what somebody writes in one language stays out of the others", async ({
  page,
}, testInfo) => {
  await openTranslated(page, testInfo, { captionStyle: "clean" });
  await tool(page, "Text");
  const title = field(page, "On-screen title");
  await title.fill("Pan");
  await expect(
    list(page).getByRole("button", { name: /^Pan Title/ }),
  ).toBeVisible();
  // Without a word of its own, the one that was written first is seen again.
  await title.fill("");
  await expect(title).toHaveAttribute("placeholder", "Not in Spanish yet");
  await expect(
    list(page).getByRole("button", { name: /^She quit her job/ }),
  ).toBeVisible();
  await expect(page.getByText("One of them has no Spanish yet.")).toBeVisible();
  await button(page, "Use post title").click();
  await expect(title).toHaveValue("Dejó su trabajo");

  // Emoji are the same in every language, new words are only in this one.
  await button(page, "Add ❌").click();
  await button(page, "Add text").click();
  await page.getByLabel("Text on the picture").fill("Mira esto");
  await expect(block(page, "Mira esto")).toBeVisible();
  await field(page, "Titles and texts in").selectOption("original");
  await expect(block(page, "Mira esto")).toBeHidden();
  await expect(block(page, "No words yet")).toBeVisible();
  await expect(block(page, "❌")).toBeVisible();
  await list(page)
    .getByRole("button", { name: /^She quit her job/ })
    .click();
  await expect(title).toHaveValue(BAKERY.headline!);
  // It is the language of the video that was chosen here.
  await tool(page, "Captions");
  await expect(field(page, "Captions in")).toHaveValue("original");

  const [bakery] = (await backup(page)).clips;
  const { headline, texts = [], translated } = bakery;
  expect(headline).toBe(BAKERY.headline);
  expect(texts.map((item) => item.text)).toHaveLength(4);
  const added = texts.find((item) => !item.text.trim())!;
  expect(translated).toEqual({
    Spanish: {
      ...WORDS!.Spanish,
      headline: "Dejó su trabajo",
      texts: { note: "Agotado a las nueve", [added.id]: "Mira esto" },
    },
  });

  // Typing is one step for each field.
  await tool(page, "Post");
  await field(page, "Post in").selectOption("Spanish");
  await field(page, "Post title").press("End");
  await field(page, "Post title").pressSequentially(" ya");
  await field(page, "Hashtags").fill("#pan");
  await expect(field(page, "Post title")).toHaveValue("Dejó su trabajo ya");
  await button(page, "Undo").click();
  await expect(field(page, "Hashtags")).toHaveValue(
    "#panadería #tiendaspequeñas",
  );
  await button(page, "Undo").click();
  await expect(field(page, "Post title")).toHaveValue("Dejó su trabajo");
});

test("a post waits for all of its lines, however often somebody stops", async ({
  page,
}, testInfo) => {
  // It stops in the middle of the post.
  await fakeTranslator(page, { says: SPANISH, answers: 4 });
  await open(page, testInfo);
  await tool(page, "Post");
  await button(page, "Add a language").click();
  await button(page, "Translate 3 captions and 3 texts").click();
  await expect(dialog(page).getByText(/^Translating… [1-9]\d%$/)).toBeVisible();
  await expect.poll(() => askedTranslator(page)).toHaveLength(5);
  await button(page, "Stop").click();
  const rest = button(page, "Translate 3 captions and 1 text");
  await expect(rest).toBeEnabled();
  await translateTheRest(page);
  await rest.click();
  await expect(dialog(page)).toBeHidden();
  expect((await backup(page)).clips[0].translated).toEqual(WORDS);
  // Nothing was asked for twice, but for the one that got no answer.
  expect(await askedTranslator(page)).toHaveLength(
    Object.keys(SPANISH).length + 1,
  );
});

test("a model translates titles and posts, too, and that is kept", async ({
  page,
}, testInfo) => {
  const asked: { id: string; text: string }[][] = [];
  await page.route("**/api/translate", async (route) => {
    const { cues } = route.request().postDataJSON();
    asked.push(cues);
    const says: Record<string, string> = SPANISH;
    await route.fulfill({
      json: {
        cues: cues.map(({ id, text }: { id: string; text: string }) => ({
          id,
          text: says[text.replace("\n", " ")],
        })),
        cost: 0.001,
      },
    });
  });
  await open(page, testInfo);
  await fromMenu(page, "AI settings");
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await button(page, "Save settings").click();
  await tool(page, "Post");
  await button(page, "Add a language").click();
  await button(page, "AI").click();
  await button(page, "Translate 3 captions and 3 texts").click();
  await expect(dialog(page)).toBeHidden();
  expect(asked.flat().map(({ text }) => text)).toEqual([
    BAKERY.headline,
    ...Object.keys(SPANISH).slice(1),
  ]);
  expect((await backup(page)).clips[0].translated).toEqual(WORDS);

  // It was paid for, so it is still there after undoing that.
  await button(page, "Undo").click();
  await expect(button(page, "Add a language")).toBeVisible();
  await button(page, "Add a language").click();
  await expect(page.getByText("Using it costs nothing.")).toBeVisible();
  await button(page, "Use the saved translation").click();
  await expect(dialog(page)).toBeHidden();
  const { clips, cues } = await backup(page);
  expect(clips[0].translated).toEqual(WORDS);
  expect(cues).toEqual(inSpanish());
  expect(asked).toHaveLength(1);
});

test("a post is drafted, or written by AI, in the language that is chosen", async ({
  page,
}, testInfo) => {
  const asked: string[] = [];
  await page.route("https://openrouter.ai/**", async (route) => {
    asked.push(route.request().postData() ?? "");
    const post = { i: 0, title: "Pan", caption: "Pan.", hashtags: ["pan"] };
    await route.fulfill({
      json: {
        choices: [{ message: { content: JSON.stringify({ posts: [post] }) } }],
      },
    });
  });
  await open(page, testInfo, {
    cues: inSpanish(2),
    clips: [{ ...BAKERY, post: undefined }, BEST],
  });
  await fromMenu(page, "AI settings");
  await page.getByLabel("OpenRouter API key").fill("test-key");
  await button(page, "Save settings").click();
  await tool(page, "Post");
  await field(page, "Post in").selectOption("Spanish");
  await button(page, "Draft it").click();
  await expect(field(page, "Post title")).toHaveValue(/rio|ahorré/);
  await button(page, "Write with AI").click();
  await expect(field(page, "Post title")).toHaveValue("Pan");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("Write in Spanish");
  expect(asked[0]).toContain("Mi madre se rio.");
  await field(page, "Post in").selectOption("original");
  await expect(field(page, "Post title")).toHaveValue("");

  // Captions of the other clip have no Spanish that could be used for it.
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await field(page, "Post in").selectOption("Spanish");
  await expect(button(page, "Draft it")).toBeDisabled();
  await expect(button(page, "Write with AI")).toBeEnabled();
  const [bakery, best] = (await backup(page)).clips;
  expect([bakery.post, best.post]).toEqual([undefined, undefined]);
  expect(bakery.translated).toEqual({
    Spanish: { post: { title: "Pan", caption: "Pan.", hashtags: ["pan"] } },
  });
});

/** How much of a row at the top of the picture is white, at the beginning. */
function titleWidth(video: string) {
  const size = [90, 160];
  const pixels = execFileSync("ffmpeg", [
    ...["-v", "error", "-i", video, "-frames:v", "1"],
    ...["-vf", `scale=${size.join(":")}:flags=area,format=rgb24`],
    ...["-f", "rawvideo", "pipe:1"],
  ]);
  const [width, height] = size;
  let most = 0;
  for (let y = 0; y < height / 2; y++) {
    let white = 0;
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      if (Math.min(...pixels.subarray(at, at + 3)) > 200) white++;
    }
    most = Math.max(most, white);
  }
  return most / width;
}

test("a batch has a video, captions and a post in every language", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const short = {
    ...{ ...BAKERY, end: 1.5, texts: undefined, headline: "Hi" },
    translated: {
      Spanish: { ...WORDS!.Spanish, headline: "Hola a todo el mundo" },
    },
  };
  await open(page, testInfo, { cues: inSpanish(), clips: [short] });
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  await field(page, "Format").selectOption("webm");
  await expect(languages(page).getByRole("button")).toHaveText([
    /^As edited\s*English$/,
    /^Spanish\s*$/,
  ]);
  await languages(page).getByRole("button", { name: "Spanish" }).click();
  await expect(
    dialog(page).getByText("1 selected · 2 videos · 00:03"),
  ).toBeVisible();
  const videos = dialog(page).getByRole("list", { name: "Videos of Bakery" });
  await expect(videos.getByRole("listitem")).toHaveText([
    /^English/,
    /^Spanish/,
  ]);
  await button(page, "Export selected").click();
  const zip = dialog(page).getByRole("button", { name: /completed as ZIP/ });
  await expect(zip).toHaveText("Download 2 completed as ZIP", {
    timeout: 60_000,
  });
  // A finished video keeps its language.
  await expect(
    languages(page).getByRole("button", { name: "Spanish" }),
  ).toBeDisabled();
  const spanish = page.waitForEvent("download");
  await button(page, "Download Bakery, Spanish").click();
  expect((await spanish).suggestedFilename()).toBe("Bakery.es.webm");

  const packed = page.waitForEvent("download");
  await zip.click();
  const files = unzipSync(await fs.readFile((await (await packed).path())!));
  expect(Object.keys(files).sort()).toEqual([
    "01 - Bakery.es.srt",
    "01 - Bakery.es.txt",
    "01 - Bakery.es.webm",
    "01 - Bakery.srt",
    "01 - Bakery.txt",
    "01 - Bakery.webm",
    "manifest.json",
  ]);
  expect(strFromU8(files["01 - Bakery.es.srt"])).toContain("Mi madre se rio.");
  expect(strFromU8(files["01 - Bakery.txt"])).toMatch(/^She quit her job\n/);
  expect(strFromU8(files["01 - Bakery.es.txt"])).toMatch(
    /^Dejó su trabajo\n\nSu madre se rio\./,
  );
  const widths: number[] = [];
  for (const name of ["01 - Bakery.webm", "01 - Bakery.es.webm"]) {
    const file = testInfo.outputPath(name);
    await fs.writeFile(file, files[name]);
    widths.push(titleWidth(file));
  }
  // Each has its own title on the picture.
  expect(widths[0]).toBeGreaterThan(0.03);
  expect(widths[1]).toBeGreaterThan(widths[0] * 2);
});

test("what is missing in a language is told before a batch begins", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, { cues: inSpanish(2) });
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  const hint = dialog(page).getByText(/no Spanish yet/);
  await expect(hint).toBeHidden();
  await languages(page).getByRole("button", { name: "Spanish" }).click();
  await expect(hint).toContainText(
    "1 caption and 3 texts have no Spanish yet.",
  );
  // It only counts what is chosen.
  await dialog(page)
    .getByRole("checkbox", { name: /^Bakery/ })
    .uncheck();
  await expect(hint).toContainText("1 caption has no Spanish yet.");
  await dialog(page)
    .getByRole("checkbox", { name: /^Bakery/ })
    .check();
  await button(page, "Translate them").click();
  await expect(
    page.getByRole("dialog", { name: "Translate captions" }),
  ).toBeVisible();
  await expect(field(page, "Translate into")).toHaveValue("Spanish");
});

test("the languages of a clip are for everybody, also on a phone", async ({
  page,
}, testInfo) => {
  await fakeTranslator(page, { says: SPANISH });
  await openTranslated(page, testInfo, { cues: inSpanish(2) });
  const audit = async (part: string) => {
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, part);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  };
  const section = (name: string) =>
    page
      .getByRole("navigation", { name: "Editor sections" })
      .getByRole("button", { name })
      .click();
  for (const device of ["desktop", "phone"]) {
    const isPhone = device === "phone";
    if (isPhone) await page.setViewportSize({ width: 390, height: 844 });
    if (isPhone) await section("Style");
    await tool(page, "Text");
    await expect(field(page, "Titles and texts in")).toBeVisible();
    await audit(".editor");
    await tool(page, "Post");
    await expect(field(page, "Post in")).toBeVisible();
    await audit(".editor");
    if (isPhone) await section("Clips");
    await button(page, "Clips 2").click();
    await fromMenu(page, "Several clips or shapes", "More ways to export");
    await languages(page).getByRole("button", { name: "English" }).click();
    await dialog(page)
      .getByRole("group", { name: "Shapes" })
      .getByRole("button", { name: "1:1 Square" })
      .click();
    await expect(button(page, "Translate it")).toBeVisible();
    await audit("dialog");
    await button(page, "Close dialog").click();
  }
});
