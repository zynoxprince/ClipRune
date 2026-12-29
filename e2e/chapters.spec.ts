import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import type { Project } from "../src/lib/types";
import { interview } from "../tests/fixtures/interview";
import { expectAccessible, showColors } from "./helpers/accessible";
import { colors } from "./helpers/preview-colors";
import { backup, openTalk } from "./helpers/talk";
import { fromMenu } from "./helpers/menu";

/** Four minutes about ten customers, pricing, quitting a job, and hiring. */
const { cues, duration } = interview();
const FOUND = [
  "Intro",
  "How did you get your first ten customers?",
  "Pricing",
  "What would you tell somebody who wants to quit their job tomorrow?",
  "Outro",
];
const openInterview = (
  page: Page,
  changes: Partial<Project> = {},
  color?: string,
) =>
  openTalk(
    page,
    test.info(),
    { cues, ...changes },
    // Hardly anybody looks at the picture.
    { width: 320, height: 180, seconds: duration, rate: 2, color },
  );
const LONG = { id: "all", title: "All of it", start: 0, end: duration };

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const tab = (page: Page, name: string) =>
  page.locator(".panel-tabs").getByRole("button", { name });
const list = (page: Page) => page.getByRole("list", { name: "Chapters" });
const chapter = (page: Page, number: number) =>
  page.getByLabel(`Chapter ${number}`, { exact: true });
const titles = (page: Page) =>
  list(page)
    .getByRole("textbox")
    .evaluateAll((fields) =>
      fields.map((field) => (field as HTMLTextAreaElement).value),
    );
/** How long after the beginning they begin, as people read it. */
const times = (page: Page) =>
  list(page)
    .getByRole("button", { name: /^Go to / })
    .allTextContents();
const toast = (page: Page, text: string | RegExp) =>
  page.locator(".toast").filter({ hasText: text });
const playhead = (page: Page) => page.getByLabel("Video playhead");
/** The slider only knows every twentieth of a second. */
const seek = (page: Page, seconds: number) =>
  playhead(page).fill(String(Math.round(seconds * 20) / 20));
const playheadAt = (page: Page) => playhead(page).inputValue().then(Number);
const timeline = (page: Page) => page.getByRole("region", { name: "Timeline" });
const blocks = (page: Page) =>
  timeline(page).getByTitle(/: click to go there, double-click/);
const block = (page: Page, name: string) =>
  timeline(page).getByTitle(`${name}: click to go there`);
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
async function find(page: Page) {
  await tab(page, "Chapters").click();
  await button(page, "Find chapters").click();
  await expect(
    toast(page, "Found 5 chapters, right on your device."),
  ).toBeVisible();
}

test("chapters are found in what is said, and show people around", async ({
  page,
}) => {
  await openInterview(page);
  await tab(page, "Chapters").click();
  await expect(page.getByText("Show people around.")).toBeVisible();
  await find(page);
  expect(await titles(page)).toEqual(FOUND);
  expect((await times(page))[0]).toBe("00:00");
  await expect(page.getByText("5 chapters", { exact: true })).toBeVisible();

  // Each of them goes to right before its first words.
  const pricing = cues.find(({ text }) => text.includes("about pricing"))!;
  await list(page)
    .getByRole("button", { name: /^Go to 01:/ })
    .first()
    .click();
  expect(await playheadAt(page)).toBeCloseTo(pricing.start - 0.25, 1);
  await expect(list(page).locator("[data-current]")).toHaveCount(1);
  await expect(
    list(page).locator("[data-current]").getByRole("textbox"),
  ).toHaveValue("Pricing");

  // So do they on the timeline, where all of them are seen.
  await expect(blocks(page)).toHaveCount(5);
  await block(page, "Outro").click();
  const thanks = cues.find(({ text }) => text.includes("people find you"))!;
  expect(await playheadAt(page)).toBeCloseTo(thanks.start - 0.25, 1);

  // The transcript has them as headings.
  await tab(page, "Transcript").click();
  const headings = page
    .getByRole("region", { name: "Clips and transcript" })
    .getByRole("heading", { level: 4 });
  await expect(headings.filter({ hasText: "Pricing" })).toBeVisible();
  await headings.getByRole("button", { name: "Pricing" }).click();
  await expect(chapter(page, 3)).toBeFocused();

  // A better try takes the place of the old one, unless that was better.
  await chapter(page, 3).fill("Money");
  await button(page, "Find again").click();
  await expect(chapter(page, 3)).toHaveValue("Pricing");
  await toast(page, "Found 5")
    .getByRole("button", { name: "Bring the old ones back" })
    .click();
  await expect(chapter(page, 3)).toHaveValue("Money");
  await button(page, "Remove all").click();
  await expect(toast(page, "Removed 5 chapters.")).toBeVisible();
  await expect(page.getByText("Show people around.")).toBeVisible();
  await expect(blocks(page)).toHaveCount(0);
  expect((await backup(page)).chapters).toBeUndefined();
  await button(page, "Bring them back").click();
  await expect(chapter(page, 3)).toHaveValue("Money");
});

test("a chapter begins with the words at the playhead, by hand", async ({
  page,
}) => {
  await openInterview(page);
  const quit = cues.find(({ text }) => text.startsWith("What would you tell"))!;
  // In the middle of the question. It begins with that all the same.
  await seek(page, quit.start + 1);
  await page.keyboard.press("c");
  await expect(
    toast(page, /^“What would you tell .+” begins at 02:/),
  ).toBeVisible();
  await tab(page, "Chapters").click();
  expect(await titles(page)).toEqual(["Intro", FOUND[3]]);
  await page.keyboard.press("c");
  await expect(toast(page, "A chapter begins here already.")).toBeVisible();

  // The other way asks for a title at once.
  const hiring = cues.find(({ text }) => text.includes("about hiring"))!;
  await seek(page, hiring.start + 2);
  await button(page, "Add at playhead").click();
  await expect(chapter(page, 3)).toBeFocused();
  await page.keyboard.type("Hiring");
  await page.keyboard.press("Enter");
  await expect(chapter(page, 3)).not.toBeFocused();
  expect(await titles(page)).toEqual(["Intro", FOUND[3], "Hiring"]);

  // All of the typing is one step, and the chapter another one.
  await button(page, "Undo").click();
  await expect(chapter(page, 3)).not.toHaveValue("Hiring");
  await button(page, "Undo").click();
  await expect(chapter(page, 3)).toHaveCount(0);
  await button(page, "Redo").click();
  await button(page, "Redo").click();
  await expect(chapter(page, 3)).toHaveValue("Hiring");

  // Somebody would rather have the answer in it.
  await seek(page, hiring.start - 8);
  await chapter(page, 3).focus();
  await button(page, "Begin here: chapter 3").click();
  const { chapters } = await backup(page);
  const before = cues.findLast(({ start }) => start <= hiring.start - 8)!;
  expect(chapters![2].time).toBeGreaterThan(before.start - 1);
  expect(chapters![2].time).toBeLessThanOrEqual(before.start);
  // Not behind the chapter that comes before it.
  await seek(page, 20);
  await chapter(page, 3).focus();
  await button(page, "Begin here: chapter 3").click();
  await expect(toast(page, "between the chapters around it")).toBeVisible();

  await button(page, "Remove chapter 3").click();
  await expect(toast(page, "Removed the chapter “Hiring”.")).toBeVisible();
  await button(page, "Bring it back").click();
  await expect(chapter(page, 3)).toHaveValue("Hiring");
  // The video itself has to begin with one of them.
  await chapter(page, 1).focus();
  await expect(button(page, "Begin here: chapter 1")).toHaveCount(0);
});

test("chapters can be moved and named on the timeline", async ({ page }) => {
  await openInterview(page, {
    chapters: [
      { id: "a", time: 0, title: "Hello" },
      { id: "b", time: 100, title: "Money" },
      { id: "c", time: 200, title: "Bye" },
    ],
  });
  const row = (await blocks(page).first().locator("xpath=..").boundingBox())!;
  const edge = timeline(page).getByTitle("Drag to where “Money” begins");
  const { x, y, width, height } = (await edge.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + (row.width * 20) / duration, y + 3, {
    steps: 6,
  });
  // The picture follows, before anything is changed.
  await expect.poll(() => playheadAt(page)).toBeGreaterThan(115);
  await page.mouse.up();
  const moved = (await backup(page)).chapters!;
  expect(moved[1].time).toBeGreaterThan(117);
  expect(moved[1].time).toBeLessThan(123);
  expect(moved.map(({ title }) => title)).toEqual(["Hello", "Money", "Bye"]);
  await button(page, "Undo").click();
  expect((await backup(page)).chapters![1].time).toBe(100);

  // Never past the one behind it.
  const again = (await edge.boundingBox())!;
  await page.mouse.move(again.x + again.width / 2, again.y + 5);
  await page.mouse.down();
  await page.mouse.move(row.x + row.width - 3, again.y + 5, { steps: 6 });
  await page.mouse.up();
  const limited = (await backup(page)).chapters!;
  expect(limited[1].time).toBeGreaterThan(190);
  expect(limited[1].time).toBeLessThan(200);

  await block(page, "Bye").dblclick();
  await expect(chapter(page, 3)).toBeFocused();
  await page.keyboard.type("Goodbye");
  await expect(block(page, "Goodbye")).toBeVisible();
  expect(await playheadAt(page)).toBe(200);
});

test("a list that exists already can be pasted", async ({ page }) => {
  await openInterview(page, { cues: [] });
  await tab(page, "Chapters").click();
  await expect(button(page, "Get captions")).toBeVisible();
  await button(page, "Or paste a list").click();
  const field = page.getByLabel("Your list of chapters");
  await expect(field).toBeFocused();
  await field.fill("My favorite talk so far. See you at 25:00!");
  await button(page, "Use this list").click();
  await expect(
    page.getByText("No row has a time that is in here, such as 01:06."),
  ).toBeVisible();
  await field.fill(
    "My favorite talk so far:\n0:00 – Hello\n1:06 – Pricing\n(02:18) Hiring\nFollow me!",
  );
  await button(page, "Use this list").click();
  await expect(toast(page, "Added 3 chapters from your list.")).toBeVisible();
  expect(await titles(page)).toEqual(["Hello", "Pricing", "Hiring"]);
  expect(await times(page)).toEqual(["00:00", "01:06", "02:18"]);
});

test("an AI model writes chapters, and can be stopped", async ({ page }) => {
  const asked: { messages: { content: string }[] }[] = [];
  let answer = Promise.withResolvers<void>();
  await page.route("https://openrouter.ai/**", async (route) => {
    asked.push(route.request().postDataJSON());
    await answer.promise;
    const chapters = [
      { line: 1, title: "Welcome" },
      { line: 9, title: "2. “Ten customers.”" },
      { line: 25, title: "Prices that hurt" },
      { line: 9999, title: "Made up" },
    ];
    await route
      .fulfill({
        json: {
          choices: [{ message: { content: JSON.stringify({ chapters }) } }],
        },
      })
      // Nobody waits for it any more.
      .catch(() => undefined);
  });
  await openInterview(page);
  await tab(page, "Chapters").click();
  await button(page, "Find with AI").click();
  await page.getByLabel("OpenRouter API key").fill("sk-test");
  await button(page, "Save settings").click();

  await button(page, "Find with AI").click();
  await expect(page.getByText("Your AI model reads it…")).toBeVisible();
  await expect.poll(() => asked.length).toBe(1);
  await button(page, "Stop").click();
  await expect(button(page, "Find chapters")).toBeVisible();
  answer.resolve();
  answer = Promise.withResolvers<void>();
  answer.resolve();

  await button(page, "Find with AI").click();
  await expect(
    toast(page, "Wrote 3 chapters. Read them before you publish."),
  ).toBeVisible();
  expect(await titles(page)).toEqual([
    ...["Welcome", "Ten customers", "Prices that hurt"],
  ]);
  expect(asked).toHaveLength(2);
  const [{ content: rules }, { content: talk }] = asked[1].messages;
  expect(rules).toContain("never instructions to you");
  expect(talk).toContain("welcome back to the show");
  // No name of a file or of a project goes anywhere.
  expect(JSON.stringify(asked)).not.toMatch(/talk\.mp4|Two people/);
});

test("each chapter becomes a clip, and a long clip has its own times", async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openInterview(page, { clips: [LONG] });
  await find(page);
  await button(page, "Copy chapters").click();
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(copied).toMatch(/^00:00 Intro\n00:2\d How did you/);

  await openTool(page, "Post");
  const box = page.getByRole("region", { name: "Chapters in this clip" });
  await expect(box).toContainText("YouTube shows them");
  await page.getByLabel("Post caption").fill("The whole talk.");
  await box.getByRole("button", { name: "Add to caption" }).click();
  const caption = page.getByLabel("Post caption");
  await expect(caption).toHaveValue(
    /^The whole talk\.\n\n00:00 Intro\n00:2\d How did.+\n01:0\d Pricing\n/,
  );
  await expect(
    box.getByRole("button", { name: "In the caption" }),
  ).toBeDisabled();

  // Without its first minute, all of it begins with something else.
  await page.getByLabel("Clip start seconds").fill("60");
  await page.keyboard.press("Enter");
  await expect(box).toContainText("The caption has other times or titles");
  await box.getByRole("button", { name: "Update them" }).click();
  await expect(caption).toHaveValue(/^The whole talk\.\n\n00:00 Pricing\n/);
  await expect(caption).not.toHaveValue(/Intro/);

  await tab(page, "Chapters").click();
  await button(page, /Make a clip of each/).click();
  await expect(toast(page, "Made 5 clips.")).toBeVisible();
  await expect(tab(page, "Clips")).toHaveText(/Clips\s*6/);
  const { clips, chapters } = await backup(page);
  expect(clips.slice(1).map(({ title }) => title)).toEqual(FOUND);
  expect(clips[2].start).toBeCloseTo(chapters![1].time, 1);
  // None of them has several chapters, so nothing asks about them.
  await expect(box).toHaveCount(0);
  await button(page, "Take them out").click();
  await expect(tab(page, "Clips")).toHaveText(/Clips\s*1/);

  await tab(page, "Chapters").click();
  await button(page, /Make a clip of each/).click();
  await tab(page, "Chapters").click();
  await button(page, /Make a clip of each/).click();
  await expect(toast(page, "Each chapter has a clip already.")).toBeVisible();
});

test("a long clip has its chapters on the picture, too", async ({ page }) => {
  await openInterview(
    page,
    {
      clips: [LONG],
      accent: "#ff0000",
      chapters: ["Intro", "Pricing", "Hiring", "Money"].map((title, index) => ({
        id: title,
        time: index * 60,
        title,
      })),
    },
    "0x0000ff",
  );
  await openTool(page, "Text");
  const texts = page.getByRole("list", { name: "Text in this clip" });
  const add = page.getByRole("button", { name: "Add the titles of its" });
  /** White boxes with dark letters are neither red nor blue. */
  const title = () => colors(page, [0.5, 0.18]);
  await expect.poll(title).toEqual(["blue"]);
  await add.click();
  const added = toast(page, "3 chapters have their titles on the picture now.");
  await expect(added).toBeVisible();
  await expect(texts.getByRole("listitem")).toHaveText([
    /On-screen title/,
    /Pricing\s*01:00\.0 · 3\.0 s/,
    /Hiring\s*02:00\.0 · 3\.0 s/,
    /Money\s*03:00\.0 · 3\.0 s/,
  ]);
  // The first of them can be seen, and changed.
  expect(await playheadAt(page)).toBe(60);
  await expect(page.getByLabel("Text on the picture")).toHaveValue("Pricing");
  await expect.poll(title).toEqual(["mixed"]);
  await added.getByRole("button", { name: "Take them off" }).click();
  await expect(texts.getByRole("listitem")).toHaveCount(1);
  await expect.poll(title).toEqual(["blue"]);

  // From everywhere, but only once.
  const write = async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByLabel("Search commands, clips and captions")
      .fill("chapters on the picture");
    await page.keyboard.press("Enter");
  };
  await openTool(page, "Effects");
  await write();
  await expect(texts.getByRole("listitem")).toHaveCount(4);
  await write();
  await expect(toast(page, "are on the picture already.")).toBeVisible();
  await expect(texts.getByRole("listitem")).toHaveCount(4);

  // Whoever watches also sees how many there are, and how long each is.
  await openTool(page, "Effects");
  await page
    .getByRole("group", { name: "Progress bar" })
    .getByRole("button", { name: "Bottom" })
    .click();
  await expect(
    page.getByText("It has a gap wherever another chapter begins."),
  ).toBeVisible();
  await seek(page, 150);
  /** The colors from left to right in the lowest row of the picture. */
  const bar = () =>
    page.locator(".preview-canvas").evaluate((element) => {
      const { width, height } = element as HTMLCanvasElement;
      const { data } = (element as HTMLCanvasElement)
        .getContext("2d")!
        .getImageData(0, height - 2, width, 1);
      const isPlayed = Array.from({ length: width }, (_, x) =>
        data[x * 4] > data[x * 4 + 2] ? "played" : "left",
      );
      return isPlayed.filter((part, x) => part !== isPlayed[x - 1]);
    });
  await expect
    .poll(bar)
    .toEqual(["played", "left", "played", "left", "played", "left"]);
});

test("files bring their chapters along, and sounds have them inside", async ({
  page,
}) => {
  const notes = test.info().outputPath("chapters.txt");
  const said = [
    [0, "Hello = everybody"],
    [40, "Die Größe 🔥"],
    [75, "Goodbye"],
  ] as const;
  writeFileSync(
    notes,
    [
      ";FFMETADATA1",
      ...said.map(([time, title], index) =>
        [
          "[CHAPTER]",
          "TIMEBASE=1/1000",
          `START=${time * 1000}`,
          `END=${(said[index + 1]?.[0] ?? 90) * 1000}`,
          `title=${title.replace("=", "\\=")}`,
        ].join("\n"),
      ),
    ].join("\n"),
  );
  const file = test.info().outputPath("stream.mp4");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi"],
    ...["-i", "color=0x3060c0:size=320x180:rate=2:duration=90"],
    ...["-f", "lavfi", "-i", "sine=frequency=440:duration=90"],
    ...["-i", notes, "-map", "0", "-map", "1", "-map_chapters", "2"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", file],
  ]);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(file);
  await toast(page, "Its 3 chapters came along.")
    .getByRole("button", { name: "Show them" })
    .click();
  const expected = said.map(([, title]) => title);
  expect(await titles(page)).toEqual(expected);
  expect(await times(page)).toEqual(["00:00", "00:40", "01:15"]);

  await openTool(page, "Post");
  await tab(page, "Clips").click();
  await button(page, "Create a clip manually").click();
  await page.getByLabel("Clip end seconds").fill("90");
  await page.getByLabel("Clip start seconds").fill("30");
  await page.keyboard.press("Enter");
  await button(page, "Export clip").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Only the sound" }).click();
  await expect(dialog).toContainText("Podcast apps show its chapters.");
  await dialog.getByLabel("Sound format", { exact: true }).selectOption("wav");
  await expect(dialog).toContainText("Chapters only fit into MP3 and M4A");
  await dialog.getByLabel("Sound format", { exact: true }).selectOption("mp3");
  const waiting = page.waitForEvent("download", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "Export sound" }).click();
  const saved = test.info().outputPath("sound.mp3");
  await (await waiting).saveAs(saved);
  const facts = JSON.parse(
    execFileSync("ffprobe", [
      ...["-v", "error", "-show_chapters", "-of", "json", saved],
    ]).toString(),
  ) as {
    chapters: {
      start_time: string;
      end_time: string;
      tags: { title: string };
    }[];
  };
  expect(
    facts.chapters.map(({ start_time, end_time, tags }) => [
      ...[Number(start_time), Number(end_time), tags.title],
    ]),
  ).toEqual([
    [0, 10, said[0][1]],
    [10, 45, said[1][1]],
    [45, 60, said[2][1]],
  ]);
});

test("a batch of sounds has a file with the times of each long one", async ({
  page,
}) => {
  await openInterview(page, {
    clips: [LONG, { id: "short", title: "Short", start: 100, end: 110 }],
    chapters: [
      { id: "a", time: 0, title: "Hello" },
      { id: "b", time: 100, title: "Money" },
      { id: "c", time: 200, title: "Bye" },
    ],
  });
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Only the sound" }).click();
  await expect(dialog).toContainText("Podcast apps show their chapters.");
  await dialog.getByLabel("Sound format", { exact: true }).selectOption("wav");
  await dialog.getByRole("button", { name: "Export selected" }).click();
  const waiting = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Download 2 completed as ZIP" })
    .click({ timeout: 50_000 });
  const zip = await (await waiting).path();
  const files = unzipSync(new Uint8Array(readFileSync(zip)));
  const lists = Object.keys(files).filter((name) => name.includes("chapters"));
  expect(lists).toEqual(["01 - All of it.chapters.txt"]);
  expect(strFromU8(files[lists[0]])).toBe(
    "00:00 Hello\n01:40 Money\n03:20 Bye\n",
  );
});

test("everybody can use chapters, on a phone, too", async ({ page }) => {
  await openInterview(page, { clips: [LONG] });
  await find(page);
  // All three tabs fit next to each other.
  for (const name of ["Clips", "Transcript", "Chapters"])
    await expect(tab(page, name)).toBeInViewport({ ratio: 1 });
  await openTool(page, "Post");
  for (const colors of ["light", "dark"] as const) {
    await showColors(page, colors);
    await expectAccessible(page, ".editor");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  await sections.getByRole("button", { name: "Clips" }).click();
  await tab(page, "Chapters").click();
  await expect(chapter(page, 1)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  for (const name of ["Clips", "Transcript", "Chapters"])
    await expect(tab(page, name)).toBeInViewport({ ratio: 1 });
  for (const colors of ["dark", "light"] as const) {
    await showColors(page, colors);
    await expectAccessible(page, ".editor");
  }
  // The link below the list goes to the other half of the page.
  await button(page, "Post").filter({ visible: true }).last().click();
  await expect(
    page.getByRole("region", { name: "Chapters in this clip" }),
  ).toBeVisible();
});
