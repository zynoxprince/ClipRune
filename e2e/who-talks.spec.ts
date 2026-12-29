import fs from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Cue, Project, TranslationRun, Word } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { backup, openTalk } from "./helpers/talk";
import { fromMenu } from "./helpers/menu";

const LINES: [start: number, end: number, speaker: number, text: string][] = [
  [0, 1.5, 0, "So you quit your job, just like that?"],
  [1.5, 3, 1, "Not quite. I saved for a year first."],
  [3, 4.2, 1, "And then it felt right."],
  [4.4, 6, 0, "What did your family say?"],
  [6, 8, 1, "My mother laughed."],
];
/** An interview, with or without knowing who says what. */
function interview(known = true, changes: Partial<Project> = {}) {
  const cues = LINES.map(([start, end, speaker, text], index): Cue => ({
    id: `cue-${index}`,
    start,
    end,
    text,
    ...(known && { speaker }),
  }));
  return {
    cues,
    words: cues.map((cue): Word => ({ ...cue, text: "word" })),
    clips: [{ id: "clip", title: "A new job", start: 0, end: 5 }],
    captionStyle: "clean" as const,
    accent: "#00ff00",
    ...changes,
  };
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const people = (page: Page) =>
  page.getByRole("region", { name: "Who is talking" });
const nameOf = (page: Page, number: number) =>
  page.getByLabel(`Name of speaker ${number}`);
/** The menu next to the caption that starts at some moment. */
const talksAt = (page: Page, time: string) =>
  page.getByLabel(`Who talks at ${time}`);
/** Who each caption says that it is from. */
const tags = (page: Page) =>
  page
    .getByLabel(/^Who talks at/)
    .evaluateAll((menus) =>
      menus.map((menu) => (menu as HTMLSelectElement).selectedOptions[0].text),
    );
const setTime = (page: Page, seconds: number) =>
  page.getByLabel("Video playhead").fill(String(seconds));
const playhead = async (page: Page) =>
  Number(await page.getByLabel("Video playhead").inputValue());
/** How many dots of the preview have exactly this color. */
const dots = (page: Page, color: string) =>
  page.locator(".preview-canvas").evaluate((element, color) => {
    const canvas = element as HTMLCanvasElement;
    const { data } = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
    const wanted = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    let found = 0;
    for (let at = 0; at < data.length; at += 4)
      if (wanted.every((value, part) => data[at + part] === value)) found++;
    return found;
  }, color);
async function openPeople(page: Page) {
  await button(page, "Transcript").click();
  await fromMenu(page, "Who is talking", "More for captions");
  await expect(people(page)).toBeVisible();
}
async function downloadAs(page: Page, type: string) {
  const waiting = page.waitForEvent("download");
  await fromMenu(page, `As ${type}`, "More for captions");
  return fs.readFile((await (await waiting).path())!, "utf8");
}

test("people get a name and a color, and captions show who talks", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, interview());
  await button(page, "Transcript").click();
  await expect
    .poll(() => tags(page))
    .toEqual(["Speaker 1", "Speaker 2", "Speaker 2", "Speaker 1", "Speaker 2"]);
  await setTime(page, 2);
  await expect.poll(() => dots(page, "#ffffff")).toBeGreaterThan(200);

  // Whoever wants to change what somebody is called begins right there.
  await talksAt(page, "00:01.5").selectOption({ label: "Names and colors…" });
  await expect(nameOf(page, 2)).toBeFocused();
  await expect(talksAt(page, "00:01.5").locator("option:checked")).toHaveText(
    "Speaker 2",
  );
  await nameOf(page, 1).fill("Anna");
  await nameOf(page, 2).fill("Ben");
  await expect
    .poll(() => tags(page))
    .toEqual(["Anna", "Ben", "Ben", "Anna", "Ben"]);
  // Nothing of this is seen in the video until somebody wants it to be.
  await expect.poll(() => dots(page, "#ffffff")).toBeGreaterThan(200);

  await button(page, "Show in captions").click();
  const colored = page.getByLabel(/^A color for each speaker/);
  await expect(colored).toBeFocused();
  await colored.check();
  await page.getByLabel(/^Show their names/).check();
  await page.getByLabel("Color of Ben").fill("#ffff00");
  await expect.poll(() => dots(page, "#ffff00")).toBeGreaterThan(400);
  expect(await dots(page, "#ffffff")).toBe(0);
  // Whoever has no color of their own begins with the accent.
  await setTime(page, 5);
  await expect.poll(() => dots(page, "#00ff00")).toBeGreaterThan(400);
  expect(await dots(page, "#ffff00")).toBe(0);

  const saved = await backup(page);
  expect(saved.speakers).toEqual([
    { name: "Anna" },
    { name: "Ben", color: "#ffff00" },
  ]);
  expect(saved).toMatchObject({ captionSpeakers: true, captionNames: true });
  expect(await downloadAs(page, "VTT")).toContain(
    "<v Ben>My mother laughed.</v>",
  );
  expect(await downloadAs(page, "TXT")).toContain(
    "[00:04] Anna: What did your family say?",
  );

  // Trying colors is one step, and each name another one.
  await button(page, "Undo").click();
  await expect(page.getByLabel("Color of Ben")).not.toHaveValue("#ffff00");
  await expect(nameOf(page, 2)).toHaveValue("Ben");
});

test("somebody says who talks in captions that nobody has told apart", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, interview(false));
  await button(page, "Captions").click();
  // Nobody is bothered with it who is alone in their videos.
  await button(page, "Transcript").click();
  await expect(page.getByLabel(/^Who talks at/)).toHaveCount(0);
  await button(page, "Say who is talking").click();
  await expect(people(page)).toBeFocused();
  await expect(people(page)).toContainText("Next to each caption");

  await talksAt(page, "00:00.0").selectOption("turn:new");
  await expect(nameOf(page, 1)).toHaveValue("");
  expect(await tags(page)).toEqual(Array(5).fill("Speaker 1"));
  const second = talksAt(page, "00:01.5");
  await expect(second.locator("optgroup").first()).toHaveAttribute(
    "label",
    "From here on (4 captions)",
  );
  await second.selectOption("turn:new");
  await talksAt(page, "00:04.4").selectOption("turn:0");
  await talksAt(page, "00:06.0").selectOption({ label: "Speaker 2" });
  await expect
    .poll(() => tags(page))
    .toEqual(["Speaker 1", "Speaker 2", "Speaker 2", "Speaker 1", "Speaker 2"]);
  await second.selectOption("one:0");
  await expect
    .poll(() => tags(page))
    .toEqual(["Speaker 1", "Speaker 1", "Speaker 2", "Speaker 1", "Speaker 2"]);
  // A new caption between two of the same person can only be theirs.
  await setTime(page, 1.2);
  await fromMenu(page, "Add caption at playhead", "More for captions");
  await expect.poll(async () => (await tags(page)).length).toBe(6);
  expect((await tags(page)).slice(0, 3)).toEqual(Array(3).fill("Speaker 1"));
  await button(page, "Undo").click();

  // Words know it as well, for everything that listens to who talks.
  const saved = await backup(page);
  const speakers = [0, 0, 1, 0, 1];
  expect(saved.cues.map(({ speaker }) => speaker)).toEqual(speakers);
  expect(saved.words?.map(({ speaker }) => speaker)).toEqual(speakers);
  await button(page, "Undo").click();
  await expect(second.locator("option:checked")).toHaveText("Speaker 2");
});

test("going through the people with the keys changes nobody else's captions", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, interview());
  await openPeople(page);
  const menu = talksAt(page, "00:04.4");
  // The next caption is one of the second speaker, too, from here on.
  await menu.press("ArrowDown");
  await expect.poll(async () => (await tags(page))[3]).toBe("Speaker 2");
  await menu.press("ArrowDown");
  await expect
    .poll(() => tags(page))
    .toEqual(["Speaker 1", "Speaker 2", "Speaker 2", "Speaker 3", "Speaker 2"]);
  // Whoever comes back to it later means all of what this person says then.
  await menu.selectOption("turn:1");
  await menu.blur();
  await expect(menu.locator("optgroup").first()).toHaveAttribute(
    "label",
    "From here on (2 captions)",
  );
});

test("one person with two numbers becomes one again", async ({
  page,
}, testInfo) => {
  const { cues, ...rest } = interview();
  cues[4].speaker = 2;
  await openTalk(page, testInfo, { cues, ...rest });
  await openPeople(page);
  await nameOf(page, 2).fill("Ben");
  const join = button(page, "Make them one person");
  await expect(join).toHaveCount(0);
  await nameOf(page, 3).fill("ben");
  await join.click();
  await expect(page.locator(".toast")).toContainText(
    "“Ben” is one person now.",
  );
  await expect(nameOf(page, 3)).toHaveCount(0);
  await expect
    .poll(() => tags(page))
    .toEqual(["Speaker 1", "Ben", "Ben", "Speaker 1", "Ben"]);
  await button(page, "Keep them apart").click();
  await expect(nameOf(page, 3)).toHaveValue("ben");
});

test("somebody can be named before they say anything, and be forgotten", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, interview(false));
  await openPeople(page);
  await button(page, "Add a person").click();
  await expect(nameOf(page, 1)).toBeFocused();
  await page.keyboard.type("Anna");
  await button(page, "Add a person").click();
  await expect(nameOf(page, 2)).toBeFocused();
  // Asking twice makes nobody else.
  await button(page, "Add a person").click();
  await expect(nameOf(page, 2)).toBeFocused();
  await expect(nameOf(page, 3)).toHaveCount(0);
  await page.keyboard.type("Ben");
  await talksAt(page, "00:00.0").selectOption({ label: "Ben" });
  await expect(button(page, "Hear Ben")).toBeVisible();
  await button(page, "Remove Anna").click();
  await expect(nameOf(page, 1)).toHaveCount(0);
  await expect(nameOf(page, 2)).toHaveValue("Ben");
  expect((await backup(page)).speakers).toEqual([{}, { name: "Ben" }]);

  // Afterwards, captions show all that can be done with them again.
  await button(page, "Close the list of people").click();
  await expect(people(page)).toHaveCount(0);
  await page.getByLabel("Caption 1", { exact: true }).click();
  await expect(button(page, "Delete caption 1")).toBeVisible();
});

test("a voice is heard for as long as its longest turn", async ({
  page,
}, testInfo) => {
  // The clip ends within that turn, and leaves out most of it.
  const { clips, ...rest } = interview();
  clips[0] = {
    ...clips[0],
    cuts: [{ start: 4.5, end: 4.9, kind: "manual" }],
  } as (typeof clips)[number];
  await openTalk(page, testInfo, { clips, ...rest });
  await openPeople(page);
  // Clips can go on and on, but nobody wants to hear a turn twice.
  await button(page, "Repeat").click();
  await button(page, "Hear Speaker 1").click();
  await expect(button(page, "Stop Speaker 1")).toBeVisible();
  await expect(button(page, "Play")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => playhead(page)).toBeCloseTo(6, 1);
  await expect(button(page, "Hear Speaker 1")).toBeVisible();

  await button(page, "Hear Speaker 2").click();
  await button(page, "Stop Speaker 2").click();
  await expect(button(page, "Play")).toBeVisible();
  expect(await playhead(page)).toBeLessThan(4.2);
});

test("whoever talks still does in another language", async ({
  page,
}, testInfo) => {
  const { cues, ...rest } = interview(false);
  // It was made before anybody knew who talks.
  const translation: TranslationRun = {
    id: "spanish",
    createdAt: 1,
    model: "test/model",
    language: "Spanish",
    source: cues,
    translated: cues.map(({ id }, index) => ({ id, text: `Línea ${index}` })),
    status: "complete",
  };
  const french: TranslationRun = {
    ...{ ...translation, id: "french", language: "French" },
    translated: cues.map(({ id }, index) => ({ id, text: `Ligne ${index}` })),
  };
  await openTalk(page, testInfo, {
    ...rest,
    // In older projects, a translation took the place of what was said.
    cues: cues.map((cue, index) => ({ ...cue, text: `Línea ${index}` })),
    translations: [french, translation],
  });
  await openPeople(page);
  await talksAt(page, "00:00.0").selectOption("turn:new");
  await talksAt(page, "00:01.5").selectOption("turn:new");
  const twoPeople = ["Speaker 1", ...Array(4).fill("Speaker 2")];
  await expect.poll(() => tags(page)).toEqual(twoPeople);
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "Línea 1",
  );
  await fromMenu(page, "Translate captions", "More for captions");
  await button(page, "AI").click();
  await page.getByLabel("Translate into").selectOption("Spanish");
  await page.getByText("Saved translations (2)").click();
  await button(page, "Restore original captions").click();
  await expect(button(page, "Restore original captions")).toBeHidden();
  await page.getByLabel("Translate into").selectOption("French");
  await button(page, "Use this translation").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(await tags(page)).toEqual(twoPeople);
  // Now they are next to each other, and all of them can be seen.
  const { cues: kept } = await backup(page);
  expect(kept[1]).toMatchObject({
    text: LINES[1][3],
    translated: { French: "Ligne 1", Spanish: "Línea 1" },
  });
});

test("a caption file brings the names of those who talk", async ({ page }) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Transcript").click();
  await fromMenu(page, "Replace all captions", "More for captions");
  await page.getByLabel("Import subtitle file", { exact: true }).setInputFiles({
    name: "talk.vtt",
    mimeType: "text/vtt",
    buffer: Buffer.from(
      [
        "WEBVTT",
        "00:00.000 --> 00:02.000\n<v Anna>So you quit your job?",
        "00:02.000 --> 00:04.000\n<v Ben>Not quite.",
      ].join("\n\n"),
    ),
  });
  await expect(page.locator(".toast")).toContainText(
    "Added 2 captions, spoken by 2 people.",
  );
  expect(await tags(page)).toEqual(["Anna", "Ben"]);

  // The menu of commands leads to them from anywhere.
  await button(page, "Clips 3").click();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill("guest");
  await page.keyboard.press("Enter");
  await expect(people(page)).toBeFocused();
  await expect(nameOf(page, 2)).toHaveValue("Ben");
});

for (const { name, width, height } of [
  { name: "a desk", width: 1280, height: 720 },
  { name: "a phone", width: 390, height: 844 },
])
  test(`people are easy to name on ${name} in both themes`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    const speakers = [
      { name: "Somebody with quite a long name for such a small place" },
      { name: "Ben" },
      { name: "ben" },
    ];
    await openTalk(page, testInfo, interview(true, { speakers }));
    if (width < 760) await button(page, "Clips").click();
    await openPeople(page);
    // There is room for a conversation, however many people it has.
    await talksAt(page, "00:06.0").scrollIntoViewIfNeeded();
    for (const time of ["00:03.0", "00:04.4", "00:06.0"])
      await expect(talksAt(page, time)).toBeInViewport();
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, ".editor");
    }
    await button(page, "Show in captions").click();
    await expect(page.getByLabel(/^A color for each speaker/)).toBeInViewport();
    await expectAccessible(page, ".editor");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
