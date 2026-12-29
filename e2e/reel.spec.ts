import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import {
  asked,
  fakeFaceWorkers,
  letGo,
  showPeople,
} from "./helpers/face-worker";
import { fromMenu, newProject } from "./helpers/menu";
import { clipTitle } from "./helpers/clips";

const fixture = (name: string) =>
  path.join(process.cwd(), "e2e/fixtures", name);
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name })
    .click();
const toast = (page: Page) => page.locator(".toast");
const clip = (id: string, title: string, start: number, end: number): Clip => ({
  id,
  title,
  start,
  end,
});

async function open(page: Page, project: Project, video?: string) {
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  if (video)
    await page
      .getByLabel("Reattach source video", { exact: true })
      .setInputFiles(fixture(video));
}

/** Videos take long to be stored until this is let go. */
async function holdStoring(page: Page) {
  await page.addInitScript(() => {
    const { put } = IDBObjectStore.prototype;
    const { addEventListener } = IDBTransaction.prototype;
    const held: (() => void)[] = [];
    const storing = new WeakSet<IDBTransaction>();
    let holding = true;
    Object.assign(window, {
      letStoringEnd() {
        holding = false;
        held.splice(0).forEach((end) => end());
      },
    });
    IDBObjectStore.prototype.put = function (value, ...rest) {
      if (this.name === "media") storing.add(this.transaction);
      return put.call(this, value, ...rest);
    };
    IDBTransaction.prototype.addEventListener = function (
      this: IDBTransaction,
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) {
      const answer = (event: Event) => {
        const end = () =>
          typeof listener === "function"
            ? listener.call(this, event)
            : listener.handleEvent(event);
        if (type === "complete" && holding && storing.has(this)) held.push(end);
        else end();
      };
      addEventListener.call(this, type, answer, options);
    };
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { letStoringEnd: () => void }).letStoringEnd(),
    );
}

/** How bright a small, colorless copy of every frame is, from 0 to 255. */
function brightness(file: string) {
  const pixels = execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file, "-vf", "scale=16:16,format=gray"],
      ...["-f", "rawvideo", "-"],
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  return Array.from({ length: pixels.length / 256 }, (_, frame) => {
    const own = pixels.subarray(frame * 256, (frame + 1) * 256);
    return own.reduce((sum, value) => sum + value, 0) / 256;
  });
}

test("one click polishes a clip, and another takes it back", async ({
  page,
}) => {
  await fakeFaceWorkers(page);
  const project = createProject("Polish", 12, "tone-with-pauses.mp4", 320, 180);
  project.clips = [clip("one", "Clip 1", 0, 6), clip("two", "Clip 2", 6, 12)];
  project.cues = [
    { id: "a", start: 0, end: 3, text: "The biggest mistake was free." },
    { id: "b", start: 4.5, end: 8, text: "I lost ten thousand dollars." },
    { id: "c", start: 9, end: 12, text: "Never work for free again." },
  ];
  const stored = await holdStoring(page);
  await open(page, project, "tone-with-pauses.mp4");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  // Without the sound, only half of it could be done.
  await expect(button(page, "Getting the sound ready…")).toBeDisabled();
  await expect(page.locator(".missing-media")).toContainText(
    "Getting your video ready.",
  );
  await page.keyboard.press("Control+k");
  await page.keyboard.type("polish this");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("The sound is not ready yet.");
  await stored();
  await button(page, "Polish this clip").click();
  await expect(toast(page)).toContainText(
    /^Polished: cut 1\.\d s of silence, highlighted key words, evened out the loudness, put a title on the picture and drafted a post\./,
  );
  await expect(clipTitle(page)).toHaveText("The biggest mistake was free");
  await openTool(page, "Post");
  await expect(page.getByLabel("Post title")).toHaveValue(
    "The biggest mistake was free",
  );
  await openTool(page, "Text");
  await expect(page.getByLabel("On-screen title", { exact: true })).toHaveValue(
    "The biggest mistake was free",
  );

  await toast(page).getByRole("button", { name: "Take it back" }).click();
  await expect(page.getByLabel("On-screen title", { exact: true })).toHaveValue(
    "",
  );
  await openTool(page, "Effects");
  await expect(clipTitle(page)).toHaveText("Clip 1");

  await fromMenu(page, "Polish all", "More for clips");
  await expect(toast(page)).toContainText(/^Polished 2 clips: cut 2\.\d s/);
  await expect(page.getByRole("button", { name: /CLIP 02/ })).toContainText(
    "I lost ten thousand dollars",
  );
  // The first search was called off. Nobody is in this video.
  await letGo(page, 0);
  await asked(page, 1);
  await showPeople(page, 1);
  await letGo(page, 1);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("polish all");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("These clips are polished already.");
});

test("a highlight reel plays clip after clip in one exported video", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const project = createProject("Reel", 12, "three-tone-video.mp4", 320, 180);
  project.clips = [
    clip("low", "Low", 0.5, 2.5),
    clip("middle", "Middle", 5, 7),
    clip("high", "High", 8.5, 11),
  ];
  await open(page, project, "three-tone-video.mp4");
  await page.getByRole("button", { name: /Make a highlight reel/ }).click();
  const dialog = page.getByRole("dialog", { name: "Make a highlight reel" });
  await expect(dialog).toContainText("3 moments · 00:06");
  // Nothing is known about what is said, so there are no lines to choose from.
  await expect(button(page, "Strongest lines")).toHaveCount(0);
  await dialog.getByRole("checkbox", { name: /Middle/ }).uncheck();
  await dialog.getByRole("checkbox", { name: /Low/ }).uncheck();
  await expect(button(page, "Make the reel")).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /Low/ }).check();
  await expect(dialog).toContainText("2 moments · 00:04");
  await dialog.getByRole("button", { name: "Fade", exact: true }).click();
  await button(page, "Make the reel").click();

  await expect(dialog).toHaveCount(0);
  await expect(toast(page)).toContainText("Your reel runs 00:04.");
  await expect(clipTitle(page)).toHaveText("Highlights");
  await expect(button(page, "Clips 4")).toBeVisible();
  await toast(page).getByRole("button", { name: "Remove it" }).click();
  await expect(button(page, "Clips 3")).toBeVisible();
  await button(page, "Redo").click();
  await expect(button(page, "Clips 4")).toBeVisible();
  await expect(clipTitle(page)).toHaveText("Highlights");
  await expect(page.locator(".preview-canvas")).toBeVisible();

  await button(page, "Export clip").click();
  await page.getByLabel("Video format").selectOption("webm");
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  await button(page, "Close dialog").click();
  const sound = decodeSound(file);
  expect(sound.seconds).toBeGreaterThan(4.45);
  expect(sound.seconds).toBeLessThan(4.6);
  expect(sound.level(440, 0.5, 1.5)).toBeGreaterThan(-25);
  expect(sound.level(1320, 0.5, 1.5)).toBeLessThan(-50);
  expect(sound.level(1320, 2.5, 3.5)).toBeGreaterThan(-25);
  expect(sound.level(440, 2.5, 3.5)).toBeLessThan(-50);
  expect(sound.level(880, 0, 4)).toBeLessThan(-50);
  // The picture goes dark where one clip ends and the other one starts.
  const light = brightness(file);
  expect(light.length).toBe(135);
  expect(Math.min(...light.slice(58, 62))).toBeLessThan(25);
  expect(Math.min(...light.slice(0, 50), ...light.slice(72))).toBeGreaterThan(
    60,
  );
});

test("a long talk becomes a short reel whose text stays easy to edit", async ({
  page,
}) => {
  const lines = [
    "Here is the biggest mistake people make with money.",
    "They wait for the perfect moment to start.",
    "I lost ten thousand dollars that way.",
    "Never let a good idea sleep for a year.",
  ];
  const project = createProject("Talk", 1200, "talk.mp4", 320, 180);
  project.cues = Array.from({ length: 240 }, (_, index) => ({
    id: `cue${index}`,
    start: index * 5 + 0.2,
    end: index * 5 + 4.8,
    text: lines[index % lines.length],
  }));
  project.words = project.cues.flatMap((cue) =>
    cue.text.split(" ").map((text, index, all) => ({
      text,
      start: cue.start + (index * 4.6) / all.length,
      end: cue.start + ((index + 0.9) * 4.6) / all.length,
    })),
  );
  project.clips = [
    clip("a", "The start", 0, 100),
    clip("b", "The middle", 500, 640),
    clip("c", "The end", 1080, 1180),
  ];
  await open(page, project);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("highlight reel");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Make a highlight reel" });
  // Five minutes would be long for a reel, so it starts with the best parts.
  await expect(button(page, "Strongest lines")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Up to 30 s").click();
  await expect(dialog).toContainText(/3 moments · 00:(2\d|30)/);
  for (const colorScheme of ["light", "dark"] as const) {
    await showColors(page, colorScheme);
    await expectAccessible(page, "dialog");
  }
  await button(page, "Make the reel").click();
  await expect(toast(page)).toContainText(/Your reel runs 00:(2\d|30)\./);

  await openTool(page, "Effects");
  const between = page.getByRole("group", { name: "Between moments" });
  await expect(between.getByRole("button", { name: "Fade" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await between.getByRole("button", { name: "Zoom" }).click();
  await expect(page.getByText("Rushes into the next moment.")).toBeVisible();

  await openTool(page, "Tighten");
  const words = page.getByRole("group", { name: "Words in this clip" });
  const more = words.getByRole("button", { name: /^Show \S+ more cut words/ });
  await expect(more).toHaveCount(2);
  const shown = await words.locator("[data-piece]").count();
  expect(shown).toBeLessThan(200);
  // One of the words at the edge of a cut brings back a little more.
  await words.locator('[aria-pressed="true"]').first().click();
  await expect(words.locator('[aria-pressed="false"]').first()).toBeVisible();
  // All of the first gap is more than fits on a page.
  await more.first().click();
  await expect(words.locator("[data-piece]")).toHaveCount(300);
  await expect(page.getByText(/^1–300 of \d+$/)).toBeVisible();
});

test("on a phone, a reel is made with a thumb", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips" })
    .click();
  await page.getByRole("button", { name: /Make a highlight reel/ }).click();
  const make = button(page, "Make the reel");
  await expect(make).toBeInViewport({ ratio: 1 });
  await make.click();
  await expect(toast(page)).toContainText("Your reel runs");
  // The new clip is there to watch at once.
  await expect(button(page, "Play")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
