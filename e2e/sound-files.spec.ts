import { execFileSync } from "node:child_process";
import { promises as fs, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import type { Clip } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { openTalk } from "./helpers/talk";
import { fromMenu, unfold } from "./helpers/menu";

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const kinds = (page: Page) =>
  dialog(page).getByRole("group", { name: "What to export" });
const format = (page: Page) =>
  dialog(page).getByLabel("Sound format", { exact: true });

/** Five of its seconds are heard: 2 to 4, and 5 to 8. */
const EVENING: Clip = {
  id: "evening",
  title: "An evening = with Zoë",
  ...{ start: 2, end: 8 },
  cuts: [{ kind: "manual", start: 4, end: 5 }],
};
const MORNING: Clip = { id: "morning", title: "Morning", start: 8, end: 11 };
const CUES = [
  { id: "a", start: 2, end: 4, text: "Good evening" },
  { id: "b", start: 8, end: 10, text: "Good morning" },
];

type Facts = {
  streams: {
    codec_name: string;
    sample_rate?: string;
    channels?: number;
    width?: number;
  }[];
  format: { duration: string; tags?: Record<string, string> };
};
const factsOf = (file: string): Facts =>
  JSON.parse(
    execFileSync("ffprobe", [
      ...["-v", "error", "-show_streams", "-show_format"],
      ...["-of", "json", file],
    ]).toString(),
  );

/** Exports what is chosen, and returns where the file is. */
async function save(page: Page, name = "Export sound") {
  const waiting = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, name).click();
  const download = await waiting;
  const file = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(file);
  return file;
}

test("the sound of a clip becomes a file of its own, in the format that somebody needs", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const project = { clips: [EVENING], cues: CUES, handle: "@night" };
  await openTalk(page, test.info(), project);
  await button(page, "Export clip").click();
  await expect(kinds(page).getByRole("button")).toHaveText([
    "Video",
    "Only the sound",
  ]);
  await expect(button(page, "Video")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Only the sound").click();
  // Nothing that only matters for a picture is asked anymore.
  for (const label of ["Video format", "Resolution", "Export method"])
    await expect(dialog(page).getByLabel(label)).toHaveCount(0);
  await expect(
    dialog(page).getByRole("button", { name: /^Get it in other shapes/ }),
  ).toHaveCount(0);
  await expect(format(page)).toHaveValue("mp3");
  await expect(dialog(page).getByText(/up to 118 KB/)).toBeVisible();

  for (const [kind, codec] of [
    ["mp3", "mp3"],
    ["m4a", "aac"],
    ["wav", "pcm_s16le"],
  ]) {
    await format(page).selectOption(kind);
    const file = await save(
      page,
      kind === "mp3" ? "Export sound" : "Export again",
    );
    await expect(
      page.getByText("Your sound is ready. Check your browser’s downloads."),
    ).toBeVisible();
    const { streams, format: facts } = factsOf(file);
    expect(streams, kind).toEqual([
      expect.objectContaining({
        ...{ codec_name: codec, sample_rate: "48000", channels: 1 },
      }),
    ]);
    // Files that only one program writes have no place for names.
    if (kind !== "wav")
      expect(facts.tags).toMatchObject({
        ...{ title: "An evening = with Zoë", artist: "@night" },
      });
    const sound = decodeSound(file);
    expect(Math.abs(sound.seconds - 5), kind).toBeLessThan(0.06);
    for (const at of [0.2, 1.5, 2.2, 4]) {
      expect(sound.level(330, at, at + 0.7), `${kind} ${at}`).toBeCloseTo(
        sound.level(330, 0.2, 0.9),
        0,
      );
      expect(sound.level(330, at, at + 0.7)).toBeGreaterThan(-30);
    }
  }
  // The other way is as near as this one was.
  await button(page, "Video").click();
  await expect(button(page, "Export video")).toBeVisible();
  await expect(page.getByText(/^Your sound is ready/)).toHaveCount(0);
});

test("a file for the sound has the cover of a podcast", async ({ page }) => {
  test.setTimeout(120_000);
  const cover = test.info().outputPath("cover.png");
  const episode = test.info().outputPath("episode.mp3");
  const ffmpeg = (...parts: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-y", ...parts]);
  ffmpeg(
    ...["-f", "lavfi", "-i", "color=0xe00000:s=640x640"],
    ...["-frames:v", "1", cover],
  );
  ffmpeg(
    ...["-f", "lavfi", "-i", "sine=frequency=440:duration=7", "-i", cover],
    ...["-map", "0", "-map", "1", "-c:a", "libmp3lame", "-c:v", "copy"],
    ...["-disposition:v", "attached_pic", "-id3v2_version", "3"],
    ...["-metadata", "title=Night people", episode],
  );
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(episode);
  await expect(page.getByLabel("Project name")).toHaveValue("Night people");
  await page.getByRole("button", { name: /^Clips/ }).click();
  await button(page, "Or use all of it as one clip").click();

  // It is a search away as well.
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search commands, clips and captions").fill("mp3");
  await page.getByRole("option", { name: "Export only the sound" }).click();
  await expect(button(page, "Only the sound")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const kind of ["mp3", "m4a"]) {
    await format(page).selectOption(kind);
    const file = await save(
      page,
      kind === "mp3" ? "Export sound" : "Export again",
    );
    expect(path.basename(file)).toBe(`Night people.${kind}`);
    const { streams, format: facts } = factsOf(file);
    expect(facts.tags?.title).toBe("Night people");
    expect(streams).toHaveLength(2);
    const picture = streams.find(({ width }) => width)!;
    expect(picture.width).toBeGreaterThan(300);
  }
});

test("a batch of sounds comes with captions, and without anything about pictures", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const post = { title: "Up early", caption: "Coffee first", hashtags: [] };
  const clips = [EVENING, { ...MORNING, post }];
  await openTalk(page, test.info(), { clips, cues: CUES });
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  await dialog(page)
    .getByRole("group", { name: "Shapes" })
    .getByRole("button", { name: "1:1 Square" })
    .click();
  await expect(
    dialog(page).getByText("2 selected · 4 videos · 00:16"),
  ).toBeVisible();
  await button(page, "Only the sound").click();
  await expect(dialog(page).getByText("2 selected · 00:08")).toBeVisible();
  for (const label of ["Format", "Resolution", "Export method"])
    await expect(dialog(page).getByLabel(label, { exact: true })).toHaveCount(
      0,
    );
  await expect(dialog(page).getByRole("group", { name: "Shapes" })).toHaveCount(
    0,
  );
  await expect(dialog(page).getByText(/720/)).toHaveCount(0);

  await button(page, "Export selected").click();
  await expect(dialog(page).getByText(/^Sound \d of 2 · /)).toBeVisible();
  const zip = dialog(page).getByRole("button", { name: /completed as ZIP/ });
  await expect(zip).toHaveText("Download 2 completed as ZIP", {
    timeout: 60_000,
  });
  // What was made says what the others are like.
  await expect(button(page, "Videos")).toBeDisabled();
  await expect(format(page)).toBeDisabled();
  await button(page, "Close dialog").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "2 finished sounds are not downloaded yet.",
  );

  const waiting = page.waitForEvent("download");
  await zip.click();
  const files = unzipSync(
    new Uint8Array(await fs.readFile((await (await waiting).path())!)),
  );
  expect(Object.keys(files).sort()).toEqual([
    "01 - An evening with Zoë.mp3",
    "01 - An evening with Zoë.srt",
    "02 - Morning.mp3",
    "02 - Morning.srt",
    "02 - Morning.txt",
    "manifest.json",
  ]);
  const { clips: listed } = JSON.parse(strFromU8(files["manifest.json"]));
  expect(listed).toHaveLength(2);
  for (const entry of listed)
    for (const key of ["width", "height"])
      expect(entry).not.toHaveProperty(key);
  const file = test.info().outputPath("morning.mp3");
  writeFileSync(file, files["02 - Morning.mp3"]);
  expect(Math.abs(decodeSound(file).seconds - 3)).toBeLessThan(0.06);
  await button(page, "Done").click();
  await expect(dialog(page)).toHaveCount(0);
});

test("formats are remembered, and nobody gets a sound who wants a video", async ({
  page,
}) => {
  await openTalk(page, test.info(), { clips: [EVENING], cues: CUES });
  await button(page, "Export clip").click();
  await dialog(page).getByLabel("Resolution").selectOption("1080");
  await unfold(dialog(page), "If something looks wrong");
  await dialog(page).getByLabel("Export method").selectOption("capture");
  // Only looking around does not change anything.
  await button(page, "Close dialog").click();
  await button(page, "Export clip").click();
  await expect(dialog(page).getByLabel("Resolution")).toHaveValue("720");
  await dialog(page).getByLabel("Resolution").selectOption("1080");
  await button(page, "Only the sound").click();
  await format(page).selectOption("wav");
  await save(page);

  await button(page, "Close dialog").click();
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await button(page, "Export clip").click();
  await expect(button(page, "Video")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(page).getByLabel("Resolution")).toHaveValue("1080");
  await expect(dialog(page).getByLabel("Export method")).toHaveValue("auto");
  await button(page, "Only the sound").click();
  await expect(format(page)).toHaveValue("wav");
});

for (const [device, viewport] of [
  ["laptop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  test(`the choice is easy to see and to use on a ${device}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const clips = [EVENING, MORNING];
    await openTalk(page, test.info(), { clips, cues: CUES });
    for (const [open, start] of [
      ["This clip", "Export sound"],
      ["Several clips or shapes", "Export selected"],
    ]) {
      await fromMenu(page, open, "More ways to export");
      await button(page, "Only the sound").click();
      await expect(button(page, start)).toBeInViewport({ ratio: 1 });
      const wider = await dialog(page).evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      );
      expect(wider).toBeLessThanOrEqual(0);
      for (const colorScheme of ["light", "dark"] as const) {
        await showColors(page, colorScheme);
        await expectAccessible(page, "dialog");
      }
      await button(page, "Close dialog").click();
    }
  });
