import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { clipTitle } from "./helpers/clips";
import { haveCores } from "./helpers/cores";
import { keepsWhatIsHeard, tellWhatIsHeard } from "./helpers/kept-sound";
import { fromMenu, newProject, unfold } from "./helpers/menu";
import { fakeSpeech } from "./helpers/speech";
import { openTalk } from "./helpers/talk";

/*
 * Whoever clicks, writes or waits gets what they wanted, whatever else the
 * studio does at the same moment.
 */

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const caption = (page: Page, number: number) =>
  page.getByLabel(`Caption ${number}`, { exact: true });
const toast = (page: Page) => page.locator(".toast");
const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const LINES = [
  "Nobody tells you this about coffee.",
  "It is the water that matters most.",
  "So use a filter, and wait a minute.",
  "And clip rune wrote all of this down.",
];
const cues = LINES.map((text, line) => ({
  ...{ id: `cue-${line}`, text },
  ...{ start: 3 * line, end: 3 * line + 2.8 },
}));
const clips = [
  { id: "water", title: "The water", start: 0, end: 6 },
  { id: "wait", title: "The wait", start: 6, end: 12 },
];
const heard = cues.map(({ start, end, text }): [number, number, string] => [
  start,
  end,
  text,
]);

test("a second click hits the same thing as the first", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  await button(page, "Transcript").click();
  await caption(page, 1).click();
  await expect(button(page, "Delete caption 1")).toBeVisible();
  // The controls of the first one go away, and the third one is below them.
  const third = caption(page, 3);
  const { x, y } = (await third.boundingBox())!;
  await page.mouse.dblclick(x + 34, y + 13);
  const chosen = () =>
    third.evaluate((field) => {
      const { value, selectionStart, selectionEnd } =
        field as HTMLTextAreaElement;
      return value.slice(selectionStart, selectionEnd).trim();
    });
  expect(LINES[2].split(" ")).toContain(await chosen());
  await expect(caption(page, 4)).toBeVisible();
  await expect(button(page, "Delete caption 1")).toHaveCount(0);
  await expect(button(page, "Delete caption 3")).toBeVisible();

  // The same goes for clips, where the second click writes a title.
  await button(page, "Clips 2").click();
  const box = (await button(page, /^CLIP 02/).boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + 34);
  await expect(page.getByLabel("Clip title", { exact: true })).toBeFocused();
  await page.keyboard.type("Patience");
  await page.keyboard.press("Enter");
  await expect(clipTitle(page)).toHaveText("Patience");
  await expect(button(page, "Clips 2")).toBeVisible();
});

test("a title that somebody writes is not lost for captions that arrive", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, heard);
  await openTalk(page, testInfo, { clips, cues: [] });
  await button(page, "Transcript").click();
  await button(page, "Add captions").click();
  await button(page, "Download model & transcribe").click();
  await button(page, "Close dialog").click();
  await button(page, "Clips 2").click();
  await button(page, "Rename").click();
  await page.keyboard.type("Why coffee");
  await speech.finish();
  await expect(toast(page)).toContainText(/Added \d+ captions/);
  // These would be shortcuts, if nobody was writing anymore.
  await page.keyboard.type(" needs dents");
  await page.keyboard.press("Enter");
  await expect(clipTitle(page)).toHaveText("Why coffee needs dents");
  await expect(button(page, "Clips 2")).toBeVisible();
  // Another list takes the place of the field, and it is still written down.
  await button(page, "Rename").click();
  await page.keyboard.type("Water");
  await button(page, "Transcript").click();
  await button(page, "Clips 2").click();
  await expect(clipTitle(page)).toHaveText("Water");
});

test("what was offered along with captions stays there", async ({
  page,
}, testInfo) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "cliprune:names",
      JSON.stringify({ names: ["ClipRune"], spellings: [] }),
    ),
  );
  const speech = await fakeSpeech(page, heard);
  await openTalk(page, testInfo, { clips: [], cues: [] });
  await button(page, "Add captions").click();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(button(page, "Clips 1")).toBeVisible();
  await expect(toast(page)).toContainText("“ClipRune” written right");
  await toast(page)
    .getByRole("button", { name: "Keep what was heard" })
    .click();
  await expect(
    page.getByRole("textbox", { name: /^Caption \d+$/ }).last(),
  ).not.toHaveValue(/ClipRune/);
  // The clip is there all the same.
  await expect(button(page, "Clips 1")).toBeVisible();
});

test("every video is heard, also right after another one", async ({
  page,
}, testInfo) => {
  await haveCores(page, 4);
  await keepsWhatIsHeard(page);
  await openTalk(page, testInfo, { clips, cues });
  // That one is still being listened to when the next one comes.
  await page.waitForTimeout(1_200);
  await fromMenu(page, "New project");
  await page
    .getByRole("dialog")
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(VIDEO);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page.waitForTimeout(1_200);
  await tellWhatIsHeard(page);
  await expect(page.locator(".audio-peaks")).toHaveCount(1);
});

test("the space bar plays after a click, whatever that was for", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  const plays = async () => {
    await page.keyboard.press("Space");
    await expect(button(page, "Pause")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(button(page, "Play")).toBeVisible();
  };
  await fromMenu(page, "Dark theme");
  await plays();
  await button(page, "Tighten").click();
  await button(page, "Bleep").click();
  await button(page, "Find swear words and names for me").click();
  const part = page.getByRole("button", { name: /^Bleep words/ });
  await expect(part).toHaveAttribute("aria-expanded", "true");
  await plays();
  await expect(part).toHaveAttribute("aria-expanded", "true");
});

test("keys that mean nothing in a menu do nothing behind it", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  const playhead = page.getByLabel("Video playhead");
  const before = await playhead.inputValue();
  await button(page, "More for clips").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(":focus")).toHaveAttribute("role", /^menuitem/);
  for (const key of ["Delete", "Backspace", "ArrowRight", "Home"])
    await page.keyboard.press(key);
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Clips 2")).toBeVisible();
  await expect(playhead).toHaveValue(before);
});

test("all that can be done with a clip stays on its card", async ({
  page,
}, testInfo) => {
  await haveCores(page, 2);
  await keepsWhatIsHeard(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await openTalk(page, testInfo, { clips, cues });
  const card = page.locator("article").first();
  await button(page, "Polish this clip").click();
  await expect(card).toContainText("Listening for pauses…");
  const inside = (await button(page, "Delete").boundingBox())!;
  const around = (await card.boundingBox())!;
  expect(inside.x + inside.width).toBeLessThanOrEqual(around.x + around.width);
  await tellWhatIsHeard(page);
  await expect(button(page, "Polish this clip")).toBeEnabled();
});

test("messages leave the buttons at the top in reach", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips, cues });
  for (const width of [800, 1001, 1120, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await button(page, "Duplicate").click();
    await page.keyboard.press("Delete");
    await expect(toast(page)).toContainText("Bring it back");
    for (const name of ["Back to projects", "Undo", "Menu", "Export clip"])
      await button(page, name).click({ trial: true, timeout: 2_000 });
    await button(page, "Dismiss notification").click();
    await expect(toast(page)).toHaveCount(0);
  }
});

test("a file that takes a while takes nobody away from another project", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const held = new WeakSet<IDBTransaction>();
    const state = Object.assign(window, { __hold: false, __release() {} });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, ...rest) {
      if (state.__hold && this.name === "media" && value instanceof Blob)
        held.add(this.transaction);
      return put.call(this, value, ...rest);
    };
    const listen = IDBTransaction.prototype.addEventListener;
    IDBTransaction.prototype.addEventListener = function (
      this: IDBTransaction,
      type: string,
      listener: (event: Event) => void,
      ...rest: unknown[]
    ) {
      const later = (event: Event) => {
        if (type === "complete" && held.has(this))
          state.__release = () => listener.call(this, event);
        else listener.call(this, event);
      };
      return listen.call(this, type, later, ...(rest as [])) as void;
    } as typeof listen;
  });
  await page.goto("/");
  const buffer = await fs.readFile(VIDEO);
  const bring = (name: string) =>
    page
      .getByLabel("Upload video", { exact: true })
      .setInputFiles({ name, mimeType: "video/mp4", buffer });
  await bring("First.mp4");
  const project = page.getByLabel("Project name");
  await expect(project).toHaveValue("First");
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await button(page, "Back to projects").click();
  await page.evaluate("window.__hold = true");
  await bring("Second.mp4");
  await expect(button(page, "Getting your file ready…")).toBeDisabled();
  await button(page, "Open First").click();
  await expect(project).toHaveValue("First");
  await page.waitForTimeout(500);
  await page.evaluate("window.__release()");
  await expect(toast(page)).toContainText("“Second” is ready.");
  await expect(project).toHaveValue("First");
  await toast(page).getByRole("button", { name: "Open it" }).click();
  await expect(project).toHaveValue("Second");
});

test("a link that does not work says so, even if its place was closed", async ({
  page,
}) => {
  let fail = () => {};
  const asked = new Promise<void>((resolve) => (fail = resolve));
  await page.route("https://example.com/**", async (route) => {
    await asked;
    await route.abort();
  });
  await page.goto("/");
  await newProject(page);
  const dialog = page.getByRole("dialog");
  await unfold(dialog, "Paste a link");
  await page.getByLabel("Link to a video").fill("https://example.com/a.mp4");
  await button(page, "Import link").click();
  await expect(dialog.getByText(/^Downloading/)).toBeVisible();
  await dialog.locator("summary", { hasText: "Paste a link" }).click();
  await expect(dialog.getByText(/^Downloading/)).toBeHidden();
  fail();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText(
    "Could not download that link.",
  );
});
