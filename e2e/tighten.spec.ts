import AxeBuilder from "@axe-core/playwright";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";

const VIDEO = path.join(process.cwd(), "e2e/fixtures/tone-with-pauses.mp4");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const words = (page: Page) =>
  page.getByRole("group", { name: "Words in this clip" });
const word = (page: Page, text: string) =>
  words(page).getByRole("button", { name: text, exact: true });
const cutWords = (page: Page) =>
  words(page).locator('[aria-pressed="true"]').allInnerTexts();
const summary = (page: Page) => page.locator("summary [role=status]");
const openTool = (page: Page) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Tighten" })
    .click();

/** Eleven words, half a second each, in one clip. */
function spokenProject(): Project {
  const text = "Um so we made this thing and it really works today.";
  const project = createProject("Spoken", 12, "tone-with-pauses.mp4", 320, 180);
  project.words = text.split(" ").map((text, index) => ({
    text,
    start: 0.5 + index * 0.6,
    end: 1 + index * 0.6,
  }));
  project.cues = [{ id: "cue", start: 0.5, end: 7, text }];
  project.clips = [
    { id: "clip", title: "The clip", start: 0, end: 8, score: 0, reason: "" },
  ];
  return project;
}
async function restore(page: Page, project: Project) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "spoken.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
}

test("pauses are heard on the device and gone from the exported video", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(VIDEO);
  await button(page, "Clips 0").click();
  await button(page, "Create a clip manually").click();
  await page.getByLabel("Clip start seconds").fill("0");
  await page.getByLabel("Clip end seconds").fill("12");
  await openTool(page);
  await expect(
    page.getByRole("checkbox", { name: /Remove filler words/ }),
  ).toBeDisabled();
  const pauses = page.getByRole("checkbox", { name: /Shorten long pauses/ });
  await pauses.click();
  await expect(page.getByText("2 pauses, silent edges included")).toBeVisible();
  await expect(pauses).toBeChecked();
  // 2.5 seconds of silence, minus a short breath around both cuts.
  await expect(summary(page)).toContainText(
    /^2 cuts · 12\.0 s → (9\.9|10\.0) s/,
  );
  // The timeline got its waveform from the same pass.
  await expect(page.locator(".audio-peaks")).toBeVisible();

  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await downloading).path())!;
  const seconds = Number(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(seconds).toBeGreaterThan(9.8);
  expect(seconds).toBeLessThan(10.1);
  const heard = spawnSync(
    "ffmpeg",
    ["-i", file, "-af", "silencedetect=noise=-40dB:d=0.35", "-f", "null", "-"],
    { encoding: "utf8" },
  ).stderr;
  expect(heard).toContain("Audio:");
  expect(heard).not.toContain("silence_start");
  await button(page, "Close dialog").click();

  await page.locator("summary").click();
  const cuts = page.getByRole("list", { name: "Cuts in this clip" });
  await expect(cuts.getByRole("listitem")).toHaveCount(2);
  await cuts.getByRole("button", { name: "Restore" }).first().click();
  await expect(summary(page)).toContainText("1 cut");
  await expect(pauses).not.toBeChecked();
  await button(page, "Undo").click();
  await expect(pauses).toBeChecked();
  await button(page, "Undo").click();
  await expect(summary(page)).toHaveCount(0);
  // Undo takes back the cuts, not what was heard.
  await expect(page.getByText("2 pauses, silent edges included")).toBeVisible();
});

/** Hears everything, but keeps it until `window.__tell()`. */
const keepsWhatIsHeard = (page: Page) =>
  page.addInitScript(() => {
    const kept: (() => void)[] = [];
    let isTold = false;
    const descriptor = Object.getOwnPropertyDescriptor(
      Worker.prototype,
      "onmessage",
    )!;
    Object.defineProperty(Worker.prototype, "onmessage", {
      ...descriptor,
      set(this: Worker, listener: (event: MessageEvent) => void) {
        descriptor.set!.call(this, (event: MessageEvent) => {
          if (isTold || event.data?.type !== "heard") listener(event);
          else kept.push(() => listener(event));
        });
      },
    });
    Object.assign(window, {
      __tell() {
        isTold = true;
        for (const tell of kept.splice(0)) tell();
      },
    });
  });
const tell = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tell(): void }).__tell());

test("work on a clip goes on while its pauses are looked for", async ({
  page,
}) => {
  await keepsWhatIsHeard(page);
  const { clips } = spokenProject();
  const project = createProject("Quiet", 12, "tone-with-pauses.mp4", 320, 180);
  await restore(page, { ...project, clips, evenLoudness: true });
  await openTool(page);
  const pauses = page.getByRole("checkbox", { name: /Shorten long pauses/ });
  await expect(pauses).toBeDisabled();
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(VIDEO);
  // Something else needs to know what is heard, which says nothing about cuts.
  await expect(page.getByText(/^Listening for silence…/)).toBeVisible();
  await expect(pauses).toBeEnabled();
  await expect(pauses).not.toBeChecked();

  await pauses.click();
  await expect(pauses).toBeChecked();
  await expect(pauses).toBeDisabled();
  await expect(summary(page)).toHaveCount(0);
  await page.getByLabel("Clip end seconds").fill("7");
  await page.getByLabel("Clip end seconds").press("Enter");
  await tell(page);
  // Only the first of its pauses is in there by now.
  await expect(page.getByText("1 pause, silent edges included")).toBeVisible();
  await expect(summary(page)).toContainText(/^1 cut · 7\.0 s → 5\.7 s/);
  await expect(pauses).toBeChecked();
  await expect(pauses).toBeEnabled();
  await button(page, "Undo").click();
  await expect(pauses).not.toBeChecked();
  await expect(page.getByLabel("Clip end seconds")).toHaveValue("7");
});

test("pauses between known words need no listening", async ({ page }) => {
  await keepsWhatIsHeard(page);
  const project = spokenProject();
  project.words = project.words!.map((word, index) =>
    index < 6 ? word : { ...word, start: word.start + 1, end: word.end + 1 },
  );
  await restore(page, { ...project, evenLoudness: true });
  await openTool(page);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(VIDEO);
  await expect(page.getByText(/^Reading audio on this device/)).toBeVisible();
  const pauses = page.getByRole("checkbox", { name: /Shorten long pauses/ });
  await expect(pauses).not.toBeChecked();
  await pauses.click();
  await expect(pauses).toBeChecked();
  await expect(summary(page)).toContainText("2 cuts");
  await pauses.click();
  await expect(pauses).not.toBeChecked();
  await expect(summary(page)).toHaveCount(0);
});

test("thousands of cuts are quick to look through", async ({ page }) => {
  const minutes = 100;
  const project = createProject("Hours", minutes * 60, "talk.mp4", 320, 180);
  const words = Array.from({ length: minutes * 60 }, (_, index) => ({
    text: `word${index}`,
    start: index,
    end: index + 0.8,
  }));
  const cues = [{ id: "cue", start: 0, end: 7, text: "Not all of it" }];
  const cuts = words
    .filter((_, index) => index % 4 === 2)
    .map(({ start, end }) => ({ kind: "manual" as const, start, end }));
  await restore(page, {
    ...{ ...project, words, cues },
    clips: [{ id: "all", title: "All", start: 0, end: 6000, cuts }],
  });
  await openTool(page);
  await expect(summary(page)).toHaveText(
    "1,500 cuts · 1:40:00 → 1:20:00saves 20:00",
  );
  // Nobody wants to begin with the first of them.
  await page.getByLabel("Video playhead").fill("4004");
  await page.locator("summary").click();
  const list = page.getByRole("list", { name: "Cuts in this clip" });
  await expect(list.getByRole("listitem")).toHaveCount(100);
  await expect(page.getByText("1,001–1,100 of 1,500")).toBeVisible();
  const here = list.getByRole("listitem").filter({ hasText: "word4002" });
  await expect(here).toBeInViewport({ ratio: 1 });
  await button(page, "Previous cuts").click();
  await expect(list).toContainText("word3602");
  await button(page, "More cuts").click();

  // The keyboard goes on with the next one.
  const restoreOf = (word: string) =>
    list
      .getByRole("listitem")
      .filter({ hasText: word })
      .getByRole("button", { name: "Restore" });
  await restoreOf("word4002").focus();
  await page.keyboard.press("Enter");
  await expect(summary(page)).toContainText("1,499 cuts");
  await expect(restoreOf("word4006")).toBeFocused();
  await expect(restoreOf("word4002")).toHaveCount(0);
});

test("cutting words with mouse and keyboard cuts them from the video", async ({
  page,
}) => {
  await restore(page, spokenProject());
  await openTool(page);
  await word(page, "thing").click();
  await expect(word(page, "thing")).toHaveAttribute("aria-pressed", "true");
  await expect(summary(page)).toContainText("1 cut · 8.0 s");

  // Dragging marks a phrase first and cuts it on release.
  const from = (await word(page, "it").boundingBox())!;
  const to = (await word(page, "works").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 5,
  });
  expect(await cutWords(page)).toEqual(["thing"]);
  await expect(words(page).locator('[data-mark="cut"]')).toHaveCount(3);
  await page.mouse.up();
  await expect
    .poll(() => cutWords(page))
    .toEqual(["thing", "it", "really", "works"]);

  // The keyboard goes on from the last word.
  await expect(word(page, "works")).toHaveAttribute("tabindex", "0");
  await word(page, "works").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(word(page, "today.")).toBeFocused();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  expect(await cutWords(page)).toEqual([
    "Um",
    "thing",
    "it",
    "really",
    "works",
    "today.",
  ]);

  await page.locator("summary").click();
  const cuts = page.getByRole("list", { name: "Cuts in this clip" });
  await expect(cuts.getByRole("listitem")).toHaveCount(3);
  await expect(cuts).toContainText("it really works today.");
  expect(
    (
      await new AxeBuilder({ page })
        .include(".inspector")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await cuts
    .getByRole("listitem")
    .filter({ hasText: "thing" })
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(word(page, "thing")).toHaveAttribute("aria-pressed", "false");

  // Captions leave the cut words out too.
  await button(page, "Export clip").click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "SRT captions" }).click();
  const srt = readFileSync((await (await downloading).path())!, "utf8");
  expect(srt).toContain("So we made this thing and");
  expect(srt).not.toContain("really");
  await button(page, "Close dialog").click();

  // Something of the clip has to remain.
  await word(page, "so").click();
  const nothing = page.getByText("That would leave nothing of this clip.");
  await expect(nothing).toHaveCount(0);
  await word(page, "and").click({ modifiers: ["Shift"] });
  await expect(nothing).toBeVisible();
  await expect(words(page).locator('[aria-pressed="false"]')).toHaveText([
    "we",
    "made",
    "this",
    "thing",
    "and",
  ]);
  await button(page, "Undo").click();
  await expect(word(page, "so")).toHaveAttribute("aria-pressed", "false");
  await expect(nothing).toHaveCount(0);
});

test("a filler found automatically stays away until it is asked back", async ({
  page,
}) => {
  await restore(page, spokenProject());
  await openTool(page);
  const fillers = page.getByRole("checkbox", { name: /Remove filler words/ });
  await fillers.check();
  await expect(word(page, "Um")).toHaveAttribute("aria-pressed", "true");
  // Cutting something else leaves the automatic cuts alone.
  await word(page, "really").click();
  await expect(fillers).toBeChecked();
  await expect(summary(page)).toContainText("2 cuts");
  await word(page, "Um").click();
  await expect(fillers).not.toBeChecked();
  expect(await cutWords(page)).toEqual(["really"]);
});

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  test("a finger cuts words sideways and scrolls up and down", async ({
    page,
    context,
  }) => {
    await restore(page, spokenProject());
    await page
      .getByRole("navigation", { name: "Editor sections" })
      .getByRole("button", { name: "Style" })
      .click();
    await openTool(page);
    await word(page, "Um").tap();
    await expect(word(page, "Um")).toHaveAttribute("aria-pressed", "true");

    const touch = await context.newCDPSession(page);
    const swipe = async (from: string, to: { x?: string; up?: number }) => {
      const centre = async (text: string) => {
        const box = (await word(page, text).boundingBox())!;
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const start = await centre(from);
      const end = to.x
        ? await centre(to.x)
        : { x: start.x, y: start.y - to.up! };
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [start],
      });
      for (let step = 1; step <= 8; step++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x: start.x + ((end.x - start.x) * step) / 8,
              y: start.y + ((end.y - start.y) * step) / 8,
            },
          ],
        });
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    await word(page, "we").scrollIntoViewIfNeeded();
    await swipe("we", { x: "this" });
    await expect
      .poll(() => cutWords(page))
      .toEqual(["Um", "we", "made", "this"]);
    await swipe("it", { up: 120 });
    await page.waitForTimeout(300);
    expect(await cutWords(page)).toEqual(["Um", "we", "made", "this"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});
