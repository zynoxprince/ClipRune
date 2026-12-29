import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { tapSpeakers } from "./helpers/speakers";
import { backup } from "./helpers/talk";
import { fromMenu, newProject, unfold } from "./helpers/menu";

/** A 440 Hz "voice" that rests from 2 to 5 seconds. */
const VIDEO = path.join(process.cwd(), "e2e/fixtures/tone-with-break.mp4");
const VOICE = 440;
/** What the sound of somebody's own is made of. */
const JINGLE = 1500;

/** A sound file with one pitch, or a silent one. */
function wav(frequency: number, seconds: number) {
  const rate = 48_000;
  const count = Math.round(rate * seconds);
  const file = Buffer.alloc(44 + count * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + count * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(count * 2, 40);
  for (let at = 0; at < count; at++)
    file.writeInt16LE(
      Math.round(9_000 * Math.sin((2 * Math.PI * frequency * at) / rate)),
      44 + at * 2,
    );
  return file;
}
const jingle = (seconds = 0.5, name = "Our jingle.wav", pitch = JINGLE) => ({
  name,
  mimeType: "audio/wav",
  buffer: wav(pitch, seconds),
});

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const slider = (page: Page, name: string) =>
  page.getByRole("slider", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const openTool = (page: Page, name = "Sound") =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const goTo = (page: Page, time: string) =>
  page.getByLabel("Video playhead").fill(time);
/** What a clip has, as the panel lists it. */
const entries = (page: Page) =>
  page.getByRole("list", { name: "Sounds in this clip" }).getByRole("listitem");
const entry = (page: Page, name: string) =>
  entries(page).filter({ hasText: name });
/** The same on the timeline. */
const block = (page: Page, name: string) =>
  page.getByTitle(`${name}: drag to move, click to change`);
const byItself = (page: Page, name: string) =>
  page.getByTitle(`${name}, by itself: click to change`);
const everywhere = (page: Page) =>
  page.getByRole("checkbox", { name: /^Sounds where something happens/ });

const clip = (id: string, start: number, end: number, more = {}): Clip => ({
  ...{ id, title: id === "one" ? "First" : "Second", start, end },
  ...more,
});
async function open(page: Page, changes: Partial<Project> = {}) {
  const project: Project = {
    ...createProject("Sounds", 12, "tone-with-break.mp4", 320, 180),
    captionStyle: "none",
    clips: [clip("one", 0, 6), clip("two", 6, 12)],
    ...changes,
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "sounds.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Sounds");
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
  return file;
}
/** Drags something from its middle, or from its right edge. */
async function drag(page: Page, what: Locator, by: number, from = "middle") {
  const box = (await what.boundingBox())!;
  const x = from === "middle" ? box.x + box.width / 2 : box.x + box.width - 3;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y);
  await page.mouse.move(x + by, y);
  await page.mouse.up();
}

test("what happens in the picture has a sound, and each can be changed", async ({
  page,
}) => {
  const sticker = {
    ...{ id: "sale", start: 1, end: 3, text: "Sale", x: 50, y: 30, size: 9 },
    ...{ style: "box" as const, color: "accent" },
  };
  await open(page, {
    transition: "flash",
    clips: [
      clip("one", 0, 11, {
        cuts: [{ kind: "manual", start: 4, end: 8 }],
        texts: [sticker],
      }),
      clip("two", 0, 4),
    ],
  });
  await expect(everywhere(page)).not.toBeChecked();
  await expect(slider(page, "Volume of all sounds")).toHaveCount(0);
  await everywhere(page).check();
  await expect(page.getByText("2 of them come in this clip.")).toBeVisible();
  await expect(byItself(page, "Pop")).toBeVisible();
  await expect(byItself(page, "Whoosh")).toBeVisible();

  // Somebody may want fewer of them.
  const kinds = page.getByRole("group", { name: "What has a sound" });
  const texts = kinds.getByRole("button", { name: "Texts" });
  await expect(texts).toHaveAttribute("aria-pressed", "true");
  await texts.click();
  await expect(
    page.getByText("One comes in this clip: “Whoosh” at 00:04.0."),
  ).toBeVisible();
  await expect(byItself(page, "Pop")).toHaveCount(0);
  await texts.click();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(
    page.getByText("There is nothing of that in this clip yet."),
  ).toBeVisible();
  await page.getByRole("button", { name: /CLIP 01/ }).click();

  // The one between moments can be switched where these are chosen, too.
  await openTool(page, "Effects");
  await page.getByLabel("With a whoosh").uncheck();
  await expect(byItself(page, "Whoosh")).toHaveCount(0);
  await expect(byItself(page, "Pop")).toBeVisible();
  await page.getByLabel("With a whoosh").check();
  await byItself(page, "Whoosh").click();
  await expect(everywhere(page)).toBeVisible();

  await button(page, "Change them by hand").click();
  await expect(toast(page)).toContainText(
    "You can change each sound of this clip now.",
  );
  await expect(everywhere(page)).not.toBeChecked();
  await expect(entries(page)).toHaveCount(2);
  await expect(entry(page, "Pop")).toContainText("00:01.0 · 0.2 s");
  await expect(entry(page, "Whoosh")).toContainText("00:04.0 · 0.9 s");
  await expect(block(page, "Whoosh")).toBeVisible();
  const { clips, soundFor } = await backup(page);
  expect(soundFor).toHaveLength(5);
  expect(clips[0].appearance?.soundFor).toEqual([]);
  expect(clips[0].sounds?.map(({ time }) => time)).toEqual([1, 8]);
  await button(page, "Take it back").click();
  await expect(entries(page)).toHaveCount(0);
  await expect(byItself(page, "Whoosh")).toBeVisible();

  // A reel can do without them.
  await page.getByRole("button", { name: /Make a highlight reel/ }).click();
  const reel = page.getByRole("dialog", { name: "Make a highlight reel" });
  await expect(reel.getByLabel("With a whoosh")).toBeChecked();
  await reel.getByLabel("With a whoosh").uncheck();
  await button(page, "Make the reel").click();
  await expect(toast(page)).toContainText("Your reel runs");
  const made = (await backup(page)).clips.at(-1)!;
  expect(made.appearance?.soundFor).toEqual([
    ...["views", "pictures", "texts", "emoji"],
  ]);
});

test("a sound goes where the playhead is, and can be changed there", async ({
  page,
}) => {
  await open(page);
  await goTo(page, "2");
  await button(page, "React").click();
  await button(page, "Add Applause at the playhead").click();
  await expect(toast(page)).toContainText("“Applause” is heard at 00:02.0.");
  await expect(entry(page, "Applause")).toContainText("00:02.0 · 3.6 s");
  // The same again is no second one.
  await button(page, "Add Applause at the playhead").click();
  await expect(toast(page)).toContainText("“Applause” is heard here already.");
  await expect(entries(page)).toHaveCount(1);

  // On the timeline it begins earlier, and is over sooner.
  await button(page, "Fit clip").click();
  const applause = block(page, "Applause");
  const second = (await applause.boundingBox())!.width / 3.6;
  await drag(page, applause, -second);
  await expect(entry(page, "Applause")).toContainText("00:01.0 · 3.6 s");
  await drag(page, applause, second * -1.6, "end");
  await expect(entry(page, "Applause")).toContainText("00:01.0 · 2.0 s");
  await expect(slider(page, "Lasts")).toHaveValue("2");
  await button(page, "Undo").click();
  await expect(entry(page, "Applause")).toContainText("00:01.0 · 3.6 s");
  await button(page, "Undo").click();
  await expect(entry(page, "Applause")).toContainText("00:02.0 · 3.6 s");
  await button(page, "Redo").click();

  await slider(page, "Volume").fill("60");
  await page
    .getByRole("combobox", { name: "Sound", exact: true })
    .selectOption("Clock");
  await expect(entry(page, "Clock")).toContainText("00:01.0 · 3.1 s");
  // A clock can go on ticking.
  await slider(page, "Lasts").fill("5");
  await goTo(page, "3");
  await button(page, "Move it to the playhead").click();
  await expect(entry(page, "Clock")).toContainText("00:03.0 · 5.0 s");
  expect((await backup(page)).clips[0].sounds).toMatchObject([
    { time: 3, sound: "clock", volume: 60, seconds: 5 },
  ]);
  await button(page, "Add it to every clip").click();
  await expect(toast(page)).toContainText("One more clip has this sound now.");
  await button(page, "Add it to every clip").click();
  await expect(toast(page)).toContainText("Every other clip has this sound");

  // What is open is what the Delete key is about.
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("Took out “Clock”.");
  await expect(entries(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /CLIP 0/ })).toHaveCount(2);
  await button(page, "Bring it back").click();
  await expect(entry(page, "Clock")).toContainText("00:03.0 · 5.0 s");
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(entry(page, "Clock")).toContainText("00:03.0 · 5.0 s");
  await entry(page, "Clock").getByRole("button").first().click();
  await expect(page.getByLabel("Video playhead")).toHaveValue("9");
});

test("sounds can be tapped in while a clip plays", async ({ page }) => {
  await open(page);
  // The one that was used last is one key away.
  await button(page, "Notice").click();
  await goTo(page, "0.5");
  await button(page, "Add Click at the playhead").click();
  await button(page, "Play").click();
  const taps: number[] = [];
  for (let tap = 0; tap < 3; tap++) {
    const before = taps.at(-1) ?? 0.8;
    await expect
      .poll(async () =>
        Number(await page.getByLabel("Video playhead").inputValue()),
      )
      .toBeGreaterThan(before + 0.4);
    taps.push(Number(await page.getByLabel("Video playhead").inputValue()));
    await page.keyboard.press("w");
  }
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "Pause").click();
  await expect(entries(page)).toHaveCount(4);
  const { sounds = [] } = (await backup(page)).clips[0];
  expect(sounds.map(({ sound }) => sound)).toEqual(Array(4).fill("click"));
  for (const [index, tap] of taps.entries()) {
    expect(sounds[index + 1].time).toBeGreaterThanOrEqual(tap - 0.05);
    expect(sounds[index + 1].time).toBeLessThan(tap + 0.5);
  }
});

test("a sound of somebody's own is heard at its moment, in every export", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const heard = await tapSpeakers(page);
  await open(page);
  await goTo(page, "3");
  await button(page, "Yours").click();
  await page.getByLabel("Sound file").setInputFiles(jingle());
  await expect(toast(page)).toContainText("“Our jingle” is heard at 00:03.0.");
  await expect(entry(page, "Our jingle")).toContainText("00:03.0 · 0.5 s");
  await expect(button(page, "Hear Our jingle")).toBeVisible();

  // From a second before it on. It is over soon.
  const intervals = [50];
  await button(page, "Play it in the clip").click();
  await expect.poll(() => heard(JINGLE), { intervals }).toBeGreaterThan(-60);
  await button(page, "Pause").click();
  await expect.poll(() => heard(JINGLE)).toBeLessThan(-90);
  // It is heard by itself, too.
  await button(page, "Hear Our jingle").click();
  await expect.poll(() => heard(JINGLE), { intervals }).toBeGreaterThan(-60);

  const file = decodeSound(await exportVideo(page, { "Video format": "webm" }));
  expect(file.seconds).toBeCloseTo(6, 1);
  const level = file.level(JINGLE, 3.05, 3.45);
  // About 8 dB below the voice, which rests here.
  const voice = file.level(VOICE, 0.5, 1.5);
  expect(level).toBeGreaterThan(voice - 14);
  expect(level).toBeLessThan(voice - 3);
  expect(file.level(JINGLE, 2.5, 2.98)).toBeLessThan(level - 40);
  expect(file.level(JINGLE, 3.54, 4.5)).toBeLessThan(level - 40);

  // A recording in real time begins a moment later than its file.
  const recorded = decodeSound(
    await exportVideo(page, {
      "Video format": "webm",
      "Export method": "capture",
    }),
  );
  expect(recorded.level(JINGLE, 3.15, 3.35)).toBeGreaterThan(level - 3);
  expect(recorded.level(JINGLE, 3.15, 3.35)).toBeLessThan(level + 3);
  expect(recorded.level(JINGLE, 2.3, 2.8)).toBeLessThan(level - 40);
  expect(recorded.level(JINGLE, 3.8, 4.5)).toBeLessThan(level - 40);
});

test("a sound whose file is gone says so, and gets it back", async ({
  page,
}) => {
  await open(page, {
    clips: [
      clip("one", 0, 6, {
        sounds: [{ id: "a", time: 2, sound: { id: "gone", name: "Gong" } }],
      }),
      clip("two", 6, 12),
    ],
  });
  await expect(entry(page, "Gong")).toContainText("Cannot be heard");
  // An export never leaves a sound out without a word.
  await button(page, "Export clip").click();
  await button(page, "Export video").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "The sound “Gong” is not on this device.",
  );
  await button(page, "Close dialog").click();

  await entry(page, "Gong").getByRole("button").click();
  await expect(
    page.getByText("“Gong” is not on this device. Choose the file again"),
  ).toBeVisible();
  await expect(slider(page, "Lasts")).toHaveCount(0);
  await page.getByLabel("Sound file").setInputFiles(jingle(1.2, "Bell.wav"));
  await expect(entry(page, "Bell")).toContainText("00:02.0 · 1.2 s");
  await expect(slider(page, "Lasts")).toHaveValue("1.2");

  await button(page, "Yours").click();
  await expect(button(page, "Hear Bell")).toBeVisible();
  await fromMenu(page, "Device storage");
  const library = page.getByRole("region", { name: "Your sounds" });
  await library.getByRole("button", { name: "Remove Bell" }).click();
  await library.getByRole("button", { name: "Remove it" }).click();
  await expect(library).toHaveCount(0);
  await button(page, "Close dialog").click();
  await expect(entry(page, "Bell")).toContainText("Cannot be heard");
  await expect(button(page, "Hear Bell")).toHaveCount(0);
});

test("a file that is no short sound is refused, where it was chosen", async ({
  page,
}) => {
  await open(page);
  await button(page, "Yours").click();
  const input = page.getByLabel("Sound file");
  await input.setInputFiles(jingle(31, "Song.wav"));
  await expect(
    page.getByText(
      "Choose a sound of up to 30 seconds. Add longer ones as music.",
    ),
  ).toHaveCount(1);
  await input.setInputFiles(jingle(1, "Nothing.wav", 0));
  await expect(
    page.getByText("This file is silent. Choose another one."),
  ).toHaveCount(1);
  await expect(entries(page)).toHaveCount(0);
  await input.setInputFiles(jingle());
  await expect(entries(page)).toHaveCount(1);
  await expect(page.getByText("This file is silent.")).toHaveCount(0);
});

test("the sample gets sounds, too", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(page.getByText("Animated sample · no audio")).toBeVisible();
  await expect(button(page, "Mute")).toBeDisabled();
  await page.getByLabel("Clip start seconds").fill("11");
  await page.getByLabel("Clip end seconds").fill("14");
  await goTo(page, "12");
  await page.keyboard.press("Control+k");
  await page
    .getByLabel("Search commands, clips and captions")
    .fill("notification");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("“Ding” is heard at 00:01.0.");
  await expect(page.getByText("Animated sample · no audio")).toHaveCount(0);
  await expect(button(page, "Mute")).toBeEnabled();
  const file = decodeSound(await exportVideo(page, { "Video format": "webm" }));
  expect(file.power(1.1, 1.4)).toBeGreaterThan(-45);
  expect(file.power(0.2, 0.7)).toBeLessThan(-80);
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`sound effects fit ${device}, in both themes`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a sample" }).click();
    if (viewport.width < 760) await button(page, "Style").click();
    await openTool(page);
    await everywhere(page).check();
    await button(page, "React").click();
    await button(page, "Add Heartbeat at the playhead").click();
    await expect(entries(page)).toHaveCount(1);
    await expect(slider(page, "Lasts")).toBeVisible();
    // Names are read as a whole.
    const cut = await page
      .getByRole("list", { name: "Sounds to choose from" })
      .locator("span")
      .evaluateAll((names) =>
        names
          .filter((name) => name.scrollWidth > name.clientWidth)
          .map((name) => name.textContent),
      );
    expect(cut).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, ".inspector");
    }
  });
