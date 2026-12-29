import { execFileSync } from "node:child_process";
import { mkdirSync, promises as fs, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { fromMenu, newProject } from "./helpers/menu";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const shape = (page: Page, name: string) =>
  dialog(page).getByRole("group", { name: "Shapes" }).getByRole("button", {
    name,
  });

/** A picture with an edge, so that something is left of every crop. */
const video = () => {
  const file = test.info().outputPath("talk.mp4");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=8"],
    ...["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:d=8"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", file],
  ]);
  return file;
};
const clip = (number: number, changes: Partial<Clip> = {}): Clip => {
  const start = ((number - 1) % 12) * 0.5;
  return {
    id: `clip-${number}`,
    title: `Idea ${number}`,
    start,
    end: start + 1,
    ...changes,
  };
};
function talk(clips: Clip[]): Project {
  const project = createProject("Shapes", 8, "talk.mp4", 640, 360);
  const cue = { id: "words", start: 0, end: 8, text: "The same words" };
  return { ...project, cues: [cue], clips };
}

async function open(page: Page, project: Project) {
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(video());
}
async function openBatch(page: Page) {
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  await dialog(page).getByLabel("Format", { exact: true }).selectOption("webm");
}

test("texts look as big as before when clips get another shape", async ({
  page,
}) => {
  const own = clip(2, { appearance: { fontSize: 9 } });
  await open(page, talk([clip(1), own]));
  const tool = (name: string) =>
    page
      .getByRole("group", { name: "Clip tools" })
      .getByRole("button", { name, exact: true })
      .click();
  const size = page.getByLabel("Text size", { exact: true });
  const choose = async (name: string) => {
    await tool("Layout");
    await page.getByRole("button", { name }).click();
    await tool("Captions");
  };
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await button(page, "All clips").click();
  await choose("16:9 YouTube");
  await expect(size).toHaveValue("3.6");
  // This one is bigger than the others, and stays so.
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(size).toHaveValue("5.4");
  await button(page, "Undo").click();
  await expect(size).toHaveValue("9");
  await button(page, "Redo").click();
  await choose("1:1 Square");
  await expect(size).toHaveValue("9");
});

const sizeOf = (file: string) =>
  execFileSync("ffprobe", [
    ...["-v", "error", "-select_streams", "v:0"],
    ...["-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", file],
  ])
    .toString()
    .trim();

test("a batch makes every shape of its clips, and more of them later", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const post = { title: "Two", caption: "", hashtags: [] };
  await open(page, talk([clip(1), clip(2, { post })]));
  await openBatch(page);
  // Nothing says anything about shapes until there is more than one.
  await expect(dialog(page).getByText("2 selected · 00:02")).toBeVisible();
  await expect(shape(page, "As edited")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await shape(page, "1:1 Square").click();
  await shape(page, "16:9 Wide").click();
  await expect(
    dialog(page).getByText("2 selected · 6 videos · 00:06"),
  ).toBeVisible();
  await button(page, "Export selected").click();
  await expect(dialog(page).getByText(/^Video \d of 6 · /)).toBeVisible();

  const zip = dialog(page).getByRole("button", { name: /completed as ZIP/ });
  await expect(zip).toHaveText("Download 6 completed as ZIP", {
    timeout: 60_000,
  });
  // A finished video keeps its shape, and new ones can join it.
  await expect(shape(page, "1:1 Square")).toBeDisabled();
  await shape(page, "4:5 Portrait").click();
  await button(page, "Continue batch").click();
  await expect(dialog(page).getByText(/^Video \d of 2 · /)).toBeVisible();
  await expect(zip).toHaveText("Download 8 completed as ZIP", {
    timeout: 60_000,
  });

  const single = page.waitForEvent("download");
  await button(page, "Download Idea 1, 1:1").click();
  expect((await single).suggestedFilename()).toBe("Idea 1 1x1.webm");
  const all = page.waitForEvent("download");
  await zip.click();
  const files = unzipSync(
    new Uint8Array(await fs.readFile((await (await all).path())!)),
  );
  // Each clip has the same words in every shape, so they are there once.
  expect(Object.keys(files).sort()).toEqual([
    "01 - Idea 1 16x9.webm",
    "01 - Idea 1 1x1.webm",
    "01 - Idea 1 4x5.webm",
    "01 - Idea 1 9x16.webm",
    "01 - Idea 1.srt",
    "02 - Idea 2 16x9.webm",
    "02 - Idea 2 1x1.webm",
    "02 - Idea 2 4x5.webm",
    "02 - Idea 2 9x16.webm",
    "02 - Idea 2.srt",
    "02 - Idea 2.txt",
    "manifest.json",
  ]);
  const folder = test.info().outputPath("videos");
  mkdirSync(folder);
  const sizes: Record<string, string> = {
    "9x16": "720x1280",
    "4x5": "720x900",
    "1x1": "720x720",
    "16x9": "1280x720",
  };
  for (const [name, bytes] of Object.entries(files)) {
    const [, made] = name.match(/ (\d+x\d+)\.webm$/) ?? [];
    if (!made) continue;
    writeFileSync(`${folder}/${name}`, bytes);
    expect(sizeOf(`${folder}/${name}`)).toBe(sizes[made]);
  }
  const { clips } = JSON.parse(strFromU8(files["manifest.json"]));
  expect(clips).toHaveLength(8);
  for (const { file, width, height } of clips)
    expect(sizes[file.match(/ (\d+x\d+)\.webm$/)[1]]).toBe(
      `${width}x${height}`,
    );

  // Everything is downloaded, so nobody has to be asked.
  await button(page, "Done").click();
  await expect(dialog(page)).toHaveCount(0);
});

/** The private file system of the browser has the same functions as a disk. */
const withFolder = (page: Page) =>
  page.addInitScript(() => {
    let refusals = 1;
    const picker = async () => {
      if (refusals-- > 0)
        throw new DOMException("The user aborted a request.", "AbortError");
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle("My clips", { create: true });
    };
    Object.assign(window, { showDirectoryPicker: picker });
  });
const filesInFolder = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle("My clips", { create: true });
    const files: Record<string, number> = {};
    for await (const handle of folder.values())
      if (handle.kind === "file")
        files[handle.name] = (
          await (handle as FileSystemFileHandle).getFile()
        ).size;
    return files;
  });

/** Presses a button as soon as a text is there, however soon that is gone. */
const pressAt = (page: Page, text: string, name: string) =>
  page.evaluate(
    ([text, name]) =>
      new Promise<void>((resolve) => {
        const look = () => {
          const dialog = document.querySelector("dialog[open]");
          if (!dialog?.textContent?.includes(text)) return;
          const button = [...dialog.querySelectorAll("button")].find(
            ({ textContent }) => textContent === name,
          );
          if (!button) return;
          changes.disconnect();
          button.click();
          resolve();
        };
        const changes = new MutationObserver(look);
        changes.observe(document.body, {
          ...{ subtree: true, childList: true, characterData: true },
        });
      }),
    [text, name],
  );
/** What a folder has of these clips. */
const namesOf = (numbers: number[]) =>
  numbers.flatMap((number) => {
    const name = `${String(number).padStart(2, "0")} - Idea ${number}`;
    return [`${name}.srt`, `${name}.webm`];
  });

test("a folder takes any number of clips and never loses a file", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await withFolder(page);
  const all = Array.from({ length: 51 }, (_, index) => index + 1);
  await open(page, talk(all.map((number) => clip(number))));
  const intoFolder = button(page, "Save into a folder…");
  const done = dialog(page).getByText("Everything is in your folder");
  await openBatch(page);
  await expect(dialog(page).getByText("50 selected · 00:50")).toBeVisible();
  await button(page, "Choose none").click();
  await button(page, "Choose all").click();
  await expect(button(page, "Export selected")).toBeDisabled();
  await expect(dialog(page).getByText(/Save into a folder to/)).toBeVisible();
  await expect(intoFolder).toBeEnabled();

  // A few of them say as much about the folder in less time.
  const numbers = all.slice(0, 11);
  await button(page, "Choose none").click();
  for (const number of numbers)
    await dialog(page)
      .getByRole("checkbox", { name: new RegExp(`Idea ${number}\\b`) })
      .check();

  // Calling off the choice of a folder is no problem worth a message.
  await intoFolder.click();
  await expect(intoFolder).toBeEnabled();
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);
  const cancelled = pressAt(page, "Video 3 of 11 · ", "Cancel");
  await intoFolder.click();
  await cancelled;
  await expect(button(page, "Continue batch")).toBeEnabled();
  const before = await filesInFolder(page);
  expect(Object.keys(before).sort()).toEqual(namesOf([1, 2]));
  await button(page, "Continue batch").click();
  await expect(done).toHaveText("Everything is in your folder “My clips”.", {
    timeout: 90_000,
  });
  const files = await filesInFolder(page);
  expect(Object.keys(files).sort()).toEqual(namesOf(numbers));
  // What was finished before is not made again.
  expect(files).toMatchObject(before);
  for (const size of Object.values(files)) expect(size).toBeGreaterThan(20);
  await button(page, "Done").click();
  await expect(dialog(page)).toHaveCount(0);

  // A second batch lands next to the first one instead of on top of it.
  await openBatch(page);
  await button(page, "Choose none").click();
  await dialog(page).getByRole("checkbox", { name: "Idea 11" }).check();
  await intoFolder.click();
  await expect(done).toBeVisible({ timeout: 30_000 });
  const after = await filesInFolder(page);
  expect(after).toMatchObject(files);
  expect(
    Object.keys(after)
      .filter((name) => !(name in files))
      .sort(),
  ).toEqual(["11 - Idea 11 (2).srt", "11 - Idea 11 (2).webm"]);
});

test("finished videos are not lost to a stray click", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, talk([clip(1)]));
  await openBatch(page);
  await button(page, "Export selected").click();
  const save = button(page, "Download Idea 1");
  await expect(save).toBeVisible({ timeout: 30_000 });
  await button(page, "Close dialog").click();
  const warning = dialog(page).getByRole("alert");
  await expect(warning).toContainText("not downloaded yet");
  await save.click();
  await expect(warning).toHaveCount(0);
  await button(page, "Close dialog").click();
  await expect(dialog(page)).toHaveCount(0);

  // Somebody who means it is asked once. This batch must not finish meanwhile.
  await page.evaluate(() => {
    VideoEncoder.prototype.flush = () => new Promise(() => undefined);
  });
  await openBatch(page);
  await button(page, "Export selected").click();
  await expect(dialog(page).getByText(/^Encoding/)).toBeVisible();
  await button(page, "Close dialog").click();
  await expect(warning).toContainText("This batch is not finished.");
  await button(page, "Close anyway").click();
  await expect(dialog(page)).toHaveCount(0);
});

for (const [device, viewport] of [
  ["laptop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  test(`other shapes are one click away on a ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page, talk([clip(1), clip(2), clip(3)]));
    await button(page, /Export clip/).click();
    await dialog(page)
      .getByRole("button", { name: "Get it in other shapes too" })
      .click();
    await expect(dialog(page)).toHaveCount(1);
    await expect(dialog(page).getByText("1 selected · 00:01")).toBeVisible();
    for (const name of ["4:5 Portrait", "1:1 Square", "16:9 Wide"])
      await shape(page, name).click();
    const pictures = dialog(page).getByRole("list", {
      name: "Videos of Idea 1",
    });
    await expect(pictures.locator("canvas")).toHaveCount(4);
    // The buttons stay in reach, and nothing sticks out to the side.
    await expect(button(page, "Export selected")).toBeInViewport({ ratio: 1 });
    const wider = await dialog(page).evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    );
    expect(wider).toBeLessThanOrEqual(0);
    for (const colorScheme of ["light", "dark"] as const) {
      await showColors(page, colorScheme);
      await expectAccessible(page, "dialog");
    }
  });
