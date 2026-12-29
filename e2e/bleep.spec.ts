import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { tapSpeakers } from "./helpers/speakers";
import { backup } from "./helpers/talk";
import { newProject, unfold } from "./helpers/menu";

/** Six seconds of a 440 Hz "voice" without any rest. */
const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const VOICE = 440;
const BEEP = 1000;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const openTool = (page: Page, name = "Sound") =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const goTo = (page: Page, time: string) =>
  page.getByLabel("Video playhead").fill(time);
/** One of a few that somebody can choose from. */
const choice = (page: Page, group: string, name: string) =>
  page
    .getByRole("group", { name: group, exact: true })
    .getByRole("button", { name, exact: true });
/** What nobody gets to hear, as the panel lists it. */
const entries = (page: Page) =>
  page
    .getByRole("list", { name: "Bleeped in this clip" })
    .getByRole("listitem");
const entry = (page: Page, name: string) =>
  entries(page).filter({ hasText: name });
/** The same on the timeline. */
const block = (page: Page, name: string) =>
  page.getByTitle(`“${name}” is bleeped: drag to move, click to change`);
const words = (page: Page) =>
  page.getByRole("group", { name: "Words to bleep in this clip" });
const word = (page: Page, text: string) =>
  words(page).getByRole("button", { name: text, exact: true });
const bleeped = (page: Page) =>
  words(page).locator('[aria-pressed="true"]').allInnerTexts();

const TEXT = "This damn thing costs Anna nine euros today.";
/** Each word takes half a second, with a short rest after it. */
const startOf = (index: number) => 0.5 + index * 0.6;
const SPOKEN = TEXT.split(" ").map((text, index) => ({
  ...{ text, start: startOf(index), end: startOf(index) + 0.5 },
}));
const clip = (id: string, start: number, end: number, more = {}): Clip => ({
  ...{ id, title: id === "one" ? "First" : "Second", start, end },
  ...more,
});
async function open(page: Page, changes: Partial<Project> = {}) {
  const project: Project = {
    ...createProject("Said", 6, "test-video.mp4", 320, 180),
    cues: [{ id: "cue", start: 0.5, end: 5.2, text: TEXT }],
    words: SPOKEN,
    clips: [clip("one", 0, 6), clip("two", 2, 6)],
    ...changes,
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "said.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Said");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(VIDEO);
  await expect(page.getByText("Source video attached.")).toBeVisible();
  await openTool(page);
}
async function exportVideo(page: Page, options: Record<string, string> = {}) {
  await button(page, "Export clip").click();
  await unfold(page, "If something looks wrong");
  for (const [label, value] of Object.entries(options))
    await page.getByLabel(label).selectOption(value);
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  await button(page, "Close dialog").click();
  return decodeSound(file);
}
/** The captions of the selected clip, as a file to post with it. */
async function subtitles(page: Page) {
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download");
  await button(page, "SRT captions").click();
  const text = await readFile((await (await downloading).path())!, "utf8");
  await button(page, "Close dialog").click();
  return text;
}

test("swear words are beeps in the video, and have stars in its captions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page);
  const found = page.getByText(/swear word|bleeped in this clip/).first();
  await expect(found).toHaveText("One swear word is said in this clip.");
  await expect(choice(page, "Swear words", "None")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await subtitles(page)).toContain("This damn thing");

  // Not everybody minds this one.
  await choice(page, "Swear words", "Strong ones").click();
  await expect(found).toContainText("No swear words were found in this clip.");
  await expect(entries(page)).toHaveCount(0);
  await choice(page, "Swear words", "All").click();
  await expect(found).toContainText("One word is bleeped in this clip.");
  await expect(entry(page, "damn")).toContainText("00:01.0 · 0.6 s");
  await expect(block(page, "damn")).toBeVisible();

  const webm = { "Video format": "webm" };
  const file = await exportVideo(page, webm);
  const voice = file.level(VOICE, 0.3, 0.9);
  expect(file.level(VOICE, 1.08, 1.62)).toBeLessThan(voice - 60);
  expect(file.level(VOICE, 1.7, 2.3)).toBeCloseTo(voice, 0);
  // Quieter than whoever talks, and only there.
  const beep = file.level(BEEP, 1.1, 1.6);
  expect(beep).toBeGreaterThan(voice - 9);
  expect(beep).toBeLessThan(voice - 3);
  expect(file.level(BEEP, 0.3, 0.95)).toBeLessThan(beep - 40);
  expect(file.level(BEEP, 1.75, 2.3)).toBeLessThan(beep - 40);

  // A recording in real time can begin a moment later than its file.
  const recorded = await exportVideo(page, {
    ...webm,
    "Export method": "capture",
  });
  // Both pitches fit into this a whole number of times, and stay apart.
  const window = 0.05;
  const steps = Array.from({ length: 270 }, (_, index) => 0.2 + index / 50);
  const silent = steps.filter(
    (at) => recorded.level(VOICE, at, at + window) < voice - 40,
  );
  expect(silent.length).toBeGreaterThanOrEqual(26);
  expect(silent.length).toBeLessThanOrEqual(34);
  expect(silent[0]).toBeGreaterThan(0.95);
  expect(silent[0]).toBeLessThan(1.3);
  const last = silent.at(-1)!;
  expect(last - silent[0]).toBeLessThan(0.7);
  expect(recorded.level(BEEP, silent[0] + 0.05, last - 0.05)).toBeCloseTo(
    beep,
    0,
  );

  expect(await subtitles(page)).toContain("This d*** thing");
  await choice(page, "What is heard instead", "Silence").click();
  await page.getByLabel(/^Stars in captions and titles/).uncheck();
  expect(await subtitles(page)).toContain("This damn thing");
  const quiet = await exportVideo(page, webm);
  expect(quiet.power(1.1, 1.6)).toBeLessThan(-90);
  expect(quiet.level(VOICE, 1.7, 2.3)).toBeCloseTo(
    quiet.level(VOICE, 0.3, 0.9),
    0,
  );
});

test("whoever listens to a clip hears what everybody will hear", async ({
  page,
}) => {
  const heard = await tapSpeakers(page);
  // One long word, so there is time to listen.
  await open(page, {
    cues: [{ id: "cue", start: 1, end: 3, text: "Damn" }],
    words: [{ text: "Damn", start: 1, end: 3 }],
    bleep: "all",
  });
  await entry(page, "Damn").getByRole("button").first().click();
  await button(page, "Play it in the clip").click();
  const intervals = [50];
  await expect.poll(() => heard(VOICE), { intervals }).toBeGreaterThan(-60);
  await expect.poll(() => heard(BEEP), { intervals }).toBeGreaterThan(-60);
  await expect.poll(() => heard(VOICE), { intervals }).toBeLessThan(-90);
  await expect.poll(() => heard(VOICE), { intervals }).toBeGreaterThan(-60);
  await expect.poll(() => heard(BEEP), { intervals }).toBeLessThan(-90);
  await button(page, "Pause").click();
});

test("names are left out as well, in one clip or in all of them", async ({
  page,
}) => {
  await open(page);
  const names = page.getByLabel("Names and other words");
  await names.fill("anna, Eur*, anna");
  await expect(entries(page)).toHaveText([/^Anna/, /^euros/]);
  await names.blur();
  await expect(names).toHaveValue("anna, Eur*");
  expect(await subtitles(page)).toContain("costs **** nine ***** today.");
  // Typing is one step back.
  await button(page, "Undo").click();
  await expect(names).toHaveValue("");
  await expect(entries(page)).toHaveCount(0);
  await button(page, "Redo").click();
  await expect(names).toHaveValue("anna, Eur*");

  await names.fill("a".repeat(61));
  await expect(page.getByText("is too long to look for.")).toBeVisible();
  await names.fill("anna");
  await expect(page.getByText("is too long to look for.")).toHaveCount(0);

  // The second clip lets everybody hear them.
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(entries(page)).toHaveText([/^Anna/]);
  await button(page, "This clip").click();
  await names.fill("today");
  await expect(entries(page)).toHaveText([/^today/]);
  // One of them can still be heard, although it is only on this list.
  await entry(page, "today").getByRole("button").first().click();
  await button(page, "Let it be heard").click();
  await expect(entries(page)).toHaveCount(0);
  await button(page, "Take it back").click();
  await expect(entries(page)).toHaveText([/^today/]);
  await names.fill("");
  await expect(entries(page)).toHaveCount(0);
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(names).toHaveValue("anna");
  await expect(entries(page)).toHaveText([/^Anna/]);
  const saved = await backup(page);
  expect(saved.bleepList).toEqual(["anna"]);
  expect(saved.clips[1].appearance).toEqual({ bleepList: [] });
});

test("words are chosen in the text, with a mouse or a keyboard", async ({
  page,
}) => {
  await open(page);
  await page.getByText("Choose words in the text").click();
  await word(page, "thing").click();
  expect(await bleeped(page)).toEqual(["thing"]);
  await expect(entry(page, "thing")).toContainText("00:01.6 · 0.6 s");
  // Playing starts a second before it.
  await expect(page.getByLabel("Video playhead")).toHaveValue("0.7");

  await word(page, "today.").scrollIntoViewIfNeeded();
  const from = (await word(page, "nine").boundingBox())!;
  const to = (await word(page, "euros").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 5,
  });
  await expect(words(page).locator('[data-mark="bleep"]')).toHaveCount(2);
  await page.mouse.up();
  expect(await bleeped(page)).toEqual(["thing", "nine", "euros"]);
  await expect(entry(page, "nine euros")).toContainText("00:03.4 · 1.2 s");

  // The tool that cuts words does this, too.
  await openTool(page, "Tighten");
  await choice(page, "What pressing a word does", "Bleep").click();
  expect(await bleeped(page)).toEqual(["thing", "nine", "euros"]);
  await word(page, "nine").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  await expect(word(page, "Anna")).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Delete");
  await expect(word(page, "costs")).toHaveAttribute("aria-pressed", "true");
  expect(await bleeped(page)).toEqual(["thing", "costs", "Anna", "euros"]);
  await expect(button(page, "Pause")).toHaveCount(0);

  // It counts wherever these words are heard.
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await choice(page, "What pressing a word does", "Bleep").click();
  expect(await bleeped(page)).toEqual(["costs", "Anna", "euros"]);
  await button(page, "Find swear words and names for me").click();
  // Not its button, or the space bar would fold it away again.
  await expect(
    page.getByRole("heading", { name: /^Bleep words/ }),
  ).toBeFocused();
  // The end of another word is heard in this clip, too.
  await expect(entries(page)).toHaveText([
    ...[/^thing/, /^costs/, /^Anna/, /^euros/],
  ]);
  // A word that is cut out has no need of it.
  await openTool(page, "Tighten");
  await page
    .getByRole("group", { name: "Words in this clip" })
    .getByRole("button", { name: "Anna" })
    .click();
  await openTool(page);
  await expect(entries(page)).toHaveText([/^thing/, /^costs/, /^euros/]);
  await page.getByText("Choose words in the text").click();
  await expect(word(page, "Anna")).toHaveCount(0);
});

test("one key bleeps the word that is heard", async ({ page }) => {
  await open(page);
  await goTo(page, "1.35");
  await page.keyboard.press("b");
  await expect(toast(page)).toContainText("“damn” is bleeped now.");
  await expect(entry(page, "damn")).toBeVisible();
  await page.keyboard.press("b");
  await expect(toast(page)).toContainText("“damn” is heard again.");
  await expect(entries(page)).toHaveCount(0);
  await button(page, "Take it back").click();
  await expect(entry(page, "damn")).toBeVisible();

  // Whoever listens is a moment late.
  await goTo(page, "0");
  await button(page, "Play").click();
  const playhead = async () =>
    Number(await page.getByLabel("Video playhead").inputValue());
  await expect.poll(playhead, { intervals: [20] }).toBeGreaterThan(3.05);
  const before = await playhead();
  await page.keyboard.press("b");
  await expect(toast(page)).toContainText("is bleeped now.");
  const after = await playhead();
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "Pause").click();
  const { bleeps = [] } = await backup(page);
  expect(bleeps).toHaveLength(2);
  const at = SPOKEN.findIndex(({ start }) => start === bleeps[1].start);
  // The word that was heard about a third of a second ago.
  expect(startOf(at)).toBeGreaterThan(before - 1);
  expect(startOf(at)).toBeLessThan(after - 0.2);
});

test("a moment can be left out that nobody has written down", async ({
  page,
}) => {
  await open(page, { cues: [], words: undefined });
  await expect(
    page.getByText("ClipRune finds swear words and names in captions."),
  ).toBeVisible();
  await expect(page.getByText("Choose words in the text")).toHaveCount(0);
  await goTo(page, "2");
  await button(page, "Bleep the moment at the playhead").click();
  await expect(toast(page)).toContainText(
    "What is heard at 00:02.0 is bleeped now.",
  );
  await expect(entry(page, "A moment")).toContainText("00:02.0 · 0.4 s");
  await page.getByRole("slider", { name: "Ends" }).fill("0.3");
  await page.getByRole("slider", { name: "Begins" }).fill("-0.2");
  await expect(entry(page, "A moment")).toContainText("00:01.8 · 0.9 s");
  const file = await exportVideo(page, { "Video format": "webm" });
  const voice = file.level(VOICE, 0.3, 1.5);
  expect(file.level(VOICE, 1.82, 2.68)).toBeLessThan(voice - 60);
  expect(file.level(BEEP, 1.85, 2.65)).toBeGreaterThan(voice - 9);
  expect(file.level(VOICE, 2.75, 3.5)).toBeCloseTo(voice, 0);

  await button(page, "Let it be heard").click();
  await expect(toast(page)).toContainText("That moment is heard again.");
  await expect(entries(page)).toHaveCount(0);
  await button(page, "Take it back").click();
  await expect(entry(page, "A moment")).toContainText("00:01.8 · 0.9 s");
  // One key does both here as well.
  await page.keyboard.press("b");
  await expect(toast(page)).toContainText("That moment is heard again.");
  await expect(entries(page)).toHaveCount(0);
  await page.keyboard.press("b");
  await expect(entry(page, "A moment")).toContainText("00:02.0 · 0.4 s");
});

test("what is left out can be dragged over the sound", async ({ page }) => {
  // Somebody waits for a moment after it.
  const [, said, next] = SPOKEN;
  await open(page, {
    ...{ bleep: "all", words: [said, { ...next, start: 3.5, end: 4 }] },
    cues: [{ id: "cue", start: 1.1, end: 4, text: "damn thing" }],
  });
  await goTo(page, "0.2");
  const damn = block(page, "damn");
  await damn.click();
  await expect(entry(page, "damn").getByRole("button").first()).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(page.getByLabel("Video playhead")).toHaveValue("1.05");

  const second = (await damn.boundingBox())!.width / 0.6;
  const drag = async (part: "middle" | "end", by: number) => {
    const box = (await damn.boundingBox())!;
    const x = box.x + (part === "end" ? box.width - 3 : box.width / 2);
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (by * second) / 2, y);
    await page.mouse.move(x + by * second, y);
    await page.mouse.up();
  };
  await drag("end", 0.5);
  await expect(entry(page, "damn")).toContainText("00:01.0 · 1.1 s");
  await drag("middle", 0.8);
  await expect(entry(page, "damn")).toContainText("00:01.8 · 1.1 s");
  const { bleeps = [] } = await backup(page);
  expect(bleeps).toHaveLength(1);
  // It is still about the same word, so this has the stars.
  expect(bleeps[0].of).toEqual([said.start, said.end]);
  expect(await subtitles(page)).toContain("d*** thing");
  await button(page, "Undo").click();
  await expect(entry(page, "damn")).toContainText("00:01.0 · 1.1 s");
  await button(page, "Undo").click();
  await expect(entry(page, "damn")).toContainText("00:01.0 · 0.6 s");

  // The Delete key is about what is open, and not about the clip.
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("“damn” is heard again.");
  await expect(damn).toHaveCount(0);
  await expect(page.getByRole("button", { name: /CLIP 0/ })).toHaveCount(2);
  await expect(choice(page, "Swear words", "All")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Take it back").click();
  await expect(damn).toBeVisible();
});

test("times that nobody knows are said to be estimated", async ({ page }) => {
  await open(page, {
    ...{ words: undefined, bleep: "all", bleepSound: "silence" },
  });
  // Pauses tell more about them, so ClipRune listens to the video by itself.
  await expect(page.locator(".audio-peaks")).toBeVisible();
  await expect(entry(page, "damn")).toContainText(
    /about 00:0\d\.\d · \d\.\d s/,
  );
  await expect(
    page.getByText("These captions do not say when each word is heard"),
  ).toBeVisible();
  // Single words can be chosen all the same.
  await page.getByText("Choose words in the text").click();
  await word(page, "euros").click();
  expect(await bleeped(page)).toEqual(["damn", "euros"]);
  await button(page, "Transcribe with word timing").click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("many of them are not in the way of everything else", async ({ page }) => {
  await open(page, { bleepList: TEXT.replace(".", "").split(" ") });
  await expect(entries(page)).toHaveCount(4);
  // Whoever clicks one in the timeline sees it all the same.
  await block(page, "euros").click();
  await expect(entry(page, "euros")).toBeInViewport();
  await expect(entries(page)).toHaveCount(8);
  await button(page, "Let it be heard").click();
  await expect(entries(page)).toHaveCount(4);
  await button(page, "Show 3 more").click();
  await expect(entries(page)).toHaveCount(7);
});

test("a command bleeps swear words, and shows where to change that", async ({
  page,
}) => {
  await open(page, {
    words: [{ ...SPOKEN[0], text: "Fuck" }],
    cues: [{ id: "cue", start: 0.5, end: 1, text: "Fuck" }],
  });
  await openTool(page, "Templates");
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill("curse");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: /^Bleep words/ }),
  ).toBeFocused();
  await expect(choice(page, "Swear words", "Strong ones")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(entry(page, "Fuck")).toBeVisible();

  // Whoever hides all of them already keeps that.
  await choice(page, "Swear words", "All").click();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill("curse");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: /^Bleep words/ }),
  ).toBeFocused();
  await expect(choice(page, "Swear words", "All")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`bleeps fit ${device}, in both themes`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a sample" }).click();
    if (viewport.width < 760) await button(page, "Style").click();
    await openTool(page);
    await page.getByLabel("Names and other words").fill("the, you, is");
    await expect(entries(page).first()).toBeVisible();
    await entries(page).first().getByRole("button").click();
    await expect(page.getByRole("slider", { name: "Begins" })).toBeVisible();
    await page.getByText("Choose words in the text").click();
    await expect(words(page)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, ".inspector");
      await expectAccessible(page, ".editor");
    }
  });
