import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { dropFiles } from "./helpers/drop";
import { microphone, type Said } from "./helpers/microphone";
import { saveVideo } from "./helpers/saved-video";
import { tapSpeakers } from "./helpers/speakers";
import { fakeSpeech } from "./helpers/speech";
import { backup } from "./helpers/talk";
import { fromMenu, newProject } from "./helpers/menu";

/** Six seconds of a 440 Hz sound, which goes on all the time. */
const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const OWN = 440;
const VOICE = 1000;
/** Two phrases with a rest between them. */
const PHRASES: Said = [
  [0.5, 1.45],
  [2.2, 3.15],
];

const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Record a voice-over" });
const clock = (page: Page) =>
  dialog(page).getByRole("timer", { name: "Recording" });
const takes = (page: Page) =>
  dialog(page)
    .getByRole("list", { name: "What you said" })
    .getByRole("listitem");
const place = (page: Page) =>
  dialog(page).getByLabel("Position in the clip", { exact: true });
const clip = (id: string, start: number, end: number, more = {}): Clip => ({
  ...{ id, title: id === "one" ? "First" : "Second", start, end },
  ...more,
});

async function open(page: Page, changes: Partial<Project> = {}, file = VIDEO) {
  const project: Project = {
    ...createProject("Trip", 6, "test-video.mp4", 320, 180),
    clips: [clip("one", 1, 6)],
    ...changes,
  };
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "trip.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Trip");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(file);
  await expect(page.getByText("Source video attached.")).toBeVisible();
}
/** Opens the dialog, where nothing is counted before somebody talks. */
async function openVoice(page: Page) {
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Sound", exact: true })
    .click();
  await button(page, "Record a voice-over").click();
  await button(dialog(page), "Off").click();
}
/** Talks for that long, from wherever the playhead is. */
async function talk(page: Page, seconds = 3.6) {
  const count = await takes(page).count();
  await button(dialog(page), "Record").click();
  await expect(clock(page)).toBeVisible();
  await expect
    .poll(() =>
      place(page).evaluate((input: HTMLInputElement) => Number(input.value)),
    )
    .toBeGreaterThan(0);
  const begin = Date.now();
  while (Date.now() - begin < seconds * 1000) await page.waitForTimeout(50);
  await button(dialog(page), "Stop").click();
  await expect(takes(page)).toHaveCount(count + 1);
}
/** From when to when something is heard, as the list says it. */
const timesOf = async (take: Locator) => {
  const text = await take.innerText();
  return [...text.matchAll(/(\d\d):(\d\d\.\d)/g)].map(
    ([, minutes, seconds]) => Number(minutes) * 60 + Number(seconds),
  );
};
/** `meanwhile` happens while the new video is on its way to the disk. */
async function add(page: Page, meanwhile?: () => Promise<void>) {
  const letGo = meanwhile && (await holdStorage(page));
  await button(dialog(page), "Add to the video").click();
  await meanwhile?.();
  await letGo?.();
  await expect(toast(page)).toContainText(
    "Your voice is a part of this video now.",
    { timeout: 30_000 },
  );
  await expect(dialog(page)).toBeHidden();
}
/** Lets nothing be stored until what it returns is called. */
async function holdStorage(page: Page) {
  const holding = await page.evaluateHandle(
    () =>
      new Promise<{ over: boolean }>((resolve) => {
        const holding = { over: false };
        const opening = indexedDB.open("cliprune-studio");
        opening.onsuccess = () => {
          const { result: database } = opening;
          const store = database
            .transaction([...database.objectStoreNames], "readwrite")
            .objectStore("metadata");
          // Whoever wants to write waits for as long as this goes on.
          const goOn = () => {
            if (holding.over) return database.close();
            store.count().onsuccess = goOn;
          };
          store.count().onsuccess = goOn;
          resolve(holding);
        };
      }),
  );
  return () => holding.evaluate((holding) => void (holding.over = true));
}
const near = (seconds: number, wanted: number, by = 0.12) =>
  expect(Math.abs(seconds - wanted)).toBeLessThan(by);

test("what somebody says over a clip is a part of its video", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await microphone(page, [PHRASES]);
  await open(page);
  await openVoice(page);
  await expect(button(dialog(page), "Add to the video")).toBeDisabled();
  await talk(page);
  const [from, to] = await timesOf(takes(page));
  near(from, PHRASES[0][0]);
  near(to, PHRASES[1][1]);
  await expect(takes(page)).toContainText("Take 1");
  await add(page);

  // The clip begins at 1 s, and so does everything that was said over it.
  const video = await saveVideo(page);
  expect(video.name).toBe("test-video with voice-over.mp4");
  const [sound, before] = [video.path, VIDEO].map(decodeSound);
  near(sound.seconds, before.seconds, 0.03);
  const usual = before.level(OWN, 0.2, 0.9);
  expect(sound.level(OWN, 0.2, 0.9)).toBeCloseTo(usual, 0);
  // It takes a second until it is back.
  expect(sound.level(OWN, 5.5, 5.9)).toBeCloseTo(usual, 0);
  for (const [from] of PHRASES) {
    // Three syllables of it. It is as loud as the video, which makes room.
    const [first, last] = [1.2 + from, 1.8 + from];
    expect(sound.level(VOICE, first, last)).toBeCloseTo(usual, -0.5);
    expect(sound.level(OWN, first, last)).toBeCloseTo(usual - 14, 0);
  }
  expect(sound.level(VOICE, 0.2, 1.35)).toBeLessThan(-70);
  expect(sound.level(VOICE, 2.7, 3.0)).toBeLessThan(-60);
  expect(sound.level(VOICE, 4.5, 5.8)).toBeLessThan(-70);
  // Nothing else has changed about it.
  const pictures = (file: string) =>
    execFileSync("ffmpeg", [
      ...["-v", "error", "-i", file, "-map", "0:v", "-c", "copy"],
      ...["-f", "h264", "-bsf:v", "h264_mp4toannexb", "-"],
    ]);
  expect(pictures(video.path).equals(pictures(VIDEO))).toBe(true);

  // One step back, and it is the same file as before.
  await button(page, "Undo").click();
  const former = await saveVideo(page);
  expect(former.name).toBe("test-video.mp4");
  expect((await readFile(former.path)).equals(await readFile(VIDEO))).toBe(
    true,
  );
  await button(page, "Redo").click();
  const again = await saveVideo(page);
  expect((await readFile(again.path)).equals(await readFile(video.path))).toBe(
    true,
  );
});

test("what somebody has said goes to where it belongs", async ({ page }) => {
  test.setTimeout(90_000);
  await microphone(page, [[[0.5, 1.45]], [[0.3, 1.25]]]);
  await open(page);
  await openVoice(page);
  await talk(page, 1.8);
  // It is where somebody wants to hear it, so the playhead goes back there.
  await expect(place(page)).toHaveValue("0");
  const first = takes(page).filter({ hasText: "Take 1" });
  const block = dialog(page).getByTitle("Take 1: drag to move");
  const box = (await block.boundingBox())!;
  const second =
    (await dialog(page).getByLabel("Position in the clip").boundingBox())!
      .width / 5;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + second, y, { steps: 4 });
  await page.mouse.move(x + 2 * second, y, { steps: 4 });
  await page.mouse.up();
  near((await timesOf(first))[0], 2.5);
  near((await timesOf(first))[1], 3.45);
  await place(page).fill("1");
  await button(dialog(page), "Move Take 1 to the playhead").click();
  near((await timesOf(first))[0], 1, 0.06);

  // The next one begins where somebody has moved to.
  await place(page).fill("3");
  await talk(page, 1.6);
  const next = takes(page).filter({ hasText: "Take 2" });
  near((await timesOf(next))[0], 3.3);
  await button(dialog(page), "Delete Take 1").click();
  await expect(takes(page)).toHaveCount(1);
  await expect(dialog(page)).toContainText("Deleted “Take 1”.");
  await button(dialog(page), "Bring it back").click();
  await expect(takes(page)).toHaveCount(2);
  near((await timesOf(first))[0], 1, 0.06);
  await add(page);
  const { path } = await saveVideo(page);
  const sound = decodeSound(path);
  const wanted = [
    [2, 2.95],
    [4.3, 5.25],
  ];
  for (const [from, to] of wanted) {
    expect(sound.level(VOICE, from + 0.2, to - 0.15)).toBeGreaterThan(-26);
    expect(sound.level(VOICE, from - 0.5, from - 0.15)).toBeLessThan(-60);
    expect(sound.level(VOICE, to + 0.15, to + 0.5)).toBeLessThan(-60);
  }
});

test("a recording begins and ends with the clip", async ({ page }) => {
  test.setTimeout(90_000);
  await microphone(page, [[[0.4, 1.35]]]);
  // Some videos take a while until they play, and nobody talks before that.
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = async function () {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return play.call(this);
    };
  });
  await open(page, { clips: [clip("one", 1, 4)] });
  await openVoice(page);
  await button(dialog(page), "3 seconds").click();
  const record = button(dialog(page), "Record");
  const stop = button(dialog(page), "Stop");
  const countdown = dialog(page).getByRole("timer").filter({ hasText: /^3$/ });

  // Whoever is not ready yet has not said anything.
  await record.click();
  await expect(countdown).toBeVisible();
  await expect(button(dialog(page), "Add to the video")).toBeDisabled();
  await stop.click();
  await expect(record).toBeEnabled();
  await expect(takes(page)).toHaveCount(0);
  await record.click();
  await expect(countdown).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(record).toBeEnabled();
  await expect(dialog(page)).toBeVisible();

  // Nothing is left to talk about at the end, so it begins from the start.
  await button(dialog(page), "Off").click();
  await place(page).fill("2.8");
  await record.dblclick();
  await expect(clock(page)).toBeVisible();
  expect(Number(await place(page).inputValue())).toBeLessThan(2);
  await expect(clock(page)).toHaveText("00:01");
  // It is over with the clip, without anybody pressing a button.
  await expect(takes(page)).toHaveCount(1, { timeout: 10_000 });
  near((await timesOf(takes(page)))[0], 0.4);
  await expect(place(page)).toHaveValue("0");
  await expect(record).toBeEnabled();
});

test("what is heard in the dialog is what the video gets", async ({ page }) => {
  test.setTimeout(90_000);
  const heard = await tapSpeakers(page);
  const said: Said = [
    [0.5, 2.25],
    [3, 3.55],
  ];
  await microphone(page, [said], VOICE, 1 / 50);
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
      Object.assign(window, { __begins: this.muted ? "silent" : "heard" });
      return play.call(this);
    };
  });
  const began = () =>
    page.evaluate(() => (window as unknown as { __begins: string }).__begins);
  await open(page);
  await page.keyboard.press("v");
  await expect(button(dialog(page), "Record")).toBeFocused();
  await button(dialog(page), "Off").click();
  const video = page.locator("video.source-video");
  const isMuted = () =>
    video.evaluate((video: HTMLVideoElement) => video.muted);
  await button(dialog(page), "Record").click();
  await expect(clock(page)).toBeVisible();
  // Microphones would hear it, too, from its first moment on.
  expect(await isMuted()).toBe(true);
  expect(await began()).toBe("silent");
  await expect
    .poll(async () => Number(await place(page).inputValue()))
    .toBeGreaterThan(3.8);
  await button(dialog(page), "Stop").click();
  await expect(takes(page)).toHaveCount(1);
  expect(await isMuted()).toBe(false);

  /** The most that comes out of the speakers while a take is played. */
  const listen = async () => {
    const most = { voice: -200, own: -200, noise: -200 };
    await button(dialog(page), "Hear Take 1").click();
    await expect
      .poll(
        async () => {
          const time = Number(await place(page).inputValue());
          if (time > 1.4 && time < 2.2) {
            most.voice = Math.max(most.voice, await heard(VOICE));
            most.own = Math.max(most.own, await heard(OWN));
          }
          // Nobody says anything there.
          if (time > 2.5) most.noise = Math.max(most.noise, await heard(3000));
          return time;
        },
        { intervals: [50] },
      )
      .toBeGreaterThan(2.8);
    await button(dialog(page), "Pause").click();
    return most;
  };
  const usual = await listen();
  // The two parts of a sentence that nobody could follow at once.
  expect(usual.voice - usual.own).toBeGreaterThan(8);
  await button(dialog(page), "As before").click();
  const together = await listen();
  expect(together.own - usual.own).toBeGreaterThan(11);
  expect(together.own - usual.own).toBeLessThan(17);
  await button(dialog(page), "Off").last().click();
  const alone = await listen();
  expect(alone.own).toBeLessThan(usual.own - 20);
  await dialog(page)
    .getByLabel(/^Turn down the noise behind your voice/)
    .uncheck();
  expect((await listen()).noise - alone.noise).toBeGreaterThan(6);
  await dialog(page).getByRole("slider", { name: "Your voice" }).fill("50");
  expect(together.voice - (await listen()).voice).toBeGreaterThan(3);

  // Whoever wears headphones hears the video while they talk.
  await dialog(page)
    .getByLabel(/^I wear headphones/)
    .check();
  await button(dialog(page), "As before").click();
  await place(page).fill("0.5");
  await button(dialog(page), "Record").click();
  await expect(clock(page)).toHaveText("00:01");
  expect(await isMuted()).toBe(false);
  expect(await began()).toBe("heard");
  // Nobody can talk while they listen to what they have said before.
  expect((await heard(OWN)) - (await heard(VOICE))).toBeGreaterThan(30);
  await expect(dialog(page)).toContainText(
    "Your microphone only hears you, as long as you wear headphones.",
  );
  await page.keyboard.press("Escape");
  await expect(clock(page)).toBeHidden();
});

test("nobody loses what they have said", async ({ page }) => {
  test.setTimeout(90_000);
  await microphone(page, [[[0.4, 1.35]]]);
  await open(page);
  await openVoice(page);
  await button(dialog(page), "Record").click();
  await expect(clock(page)).toHaveText("00:01");
  await page.keyboard.press("Escape");
  await expect(takes(page)).toHaveCount(1);
  const question = dialog(page).getByRole("alert").filter({
    hasText: "Your voice is not in the video yet.",
  });
  await page.keyboard.press("Escape");
  await expect(question).toContainText(
    "What you recorded stays with your recordings, where you can save it as a file.",
  );
  await button(dialog(page), "Go on here").click();
  await expect(question).toBeHidden();
  await expect(takes(page)).toHaveCount(1);
  await button(dialog(page), "Cancel").click();
  await button(dialog(page), "Close without it").click();
  await expect(dialog(page)).toBeHidden();

  // It waits there until somebody needs it.
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await button(page, "Back to projects").click();
  await expect(
    page.getByText("Something you recorded is not in a project yet."),
  ).toBeVisible();
  await page.locator(".project-card").first().click();
  await openVoice(page);
  await talk(page, 1.6);
  await add(page, async () => {
    const saving = button(dialog(page), "Saving it on this device…");
    await expect(saving).toBeVisible();
    // Browsers close a dialog after a few of these, whatever a page says.
    for (let times = 0; times < 5; times++) await page.keyboard.press("Escape");
    await expect(saving).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
  });
  await button(page, "Back to projects").click();
  await expect(page.locator(".project-card")).toHaveCount(1);
  await button(page, "Have a look").click();
  await expect(
    page
      .getByRole("region", { name: "Not in a project yet" })
      .getByRole("button", { name: /^Look at/ }),
  ).toHaveCount(1);
});

test("a file with a voice does as well as a microphone", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("No.", "NotAllowedError"));
  });
  await open(page);
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Sound", exact: true })
    .click();
  await button(page, "Record a voice-over").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "may not use your microphone yet",
  );
  await expect(button(dialog(page), "Record")).toBeDisabled();
  await expect(button(dialog(page), "Try again")).toBeEnabled();
  await place(page).fill("2");
  // Whoever chooses no file after all only closes that window.
  const chooser = dialog(page).getByLabel("File with your voice");
  await chooser.dispatchEvent("cancel");
  await expect(dialog(page)).toBeVisible();
  const file = testInfo.outputPath("My intro.wav");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i"],
    `sine=frequency=${VOICE}:duration=1.5`,
    // A rest without any noise, as in voices that a machine has made.
    ...["-af", "volume=0:enable='between(t,0.6,1)'", file],
  ]);
  await chooser.setInputFiles(file);
  await expect(takes(page)).toContainText("My intro");
  expect(await timesOf(takes(page))).toEqual([2, 3.5]);
  await button(dialog(page), "Delete My intro").click();
  await expect(takes(page)).toHaveCount(0);
  await expect(dialog(page)).toContainText("Deleted “My intro”.");
  await dropFiles(page, [file], () =>
    expect(dialog(page)).toContainText(
      "Drop a file with your voice here. It begins at the playhead.",
    ),
  );
  await expect(takes(page)).toHaveCount(1);
  expect(await timesOf(takes(page))).toEqual([2, 3.5]);
  await add(page);
  const { path } = await saveVideo(page);
  const sound = decodeSound(path);
  for (const [from, to] of [
    [3.05, 3.55],
    [4.05, 4.45],
  ])
    expect(sound.level(VOICE, from, to)).toBeGreaterThan(-24);
  for (const [from, to] of [
    [2.4, 2.95],
    [3.65, 3.95],
    [4.55, 5.5],
  ])
    expect(sound.level(VOICE, from, to)).toBeLessThan(-60);
});

test("captions follow what is said now", async ({ page }) => {
  test.setTimeout(90_000);
  const speech = await fakeSpeech(page, [[0.3, 1.6, "Look at this."]]);
  await microphone(page, [[[0.5, 2.45]]]);
  const cue = (id: string, start: number, end: number, text: string) => ({
    ...{ id, start, end, text },
  });
  await open(page, {
    cues: [
      cue("a", 0.2, 0.9, "Before"),
      cue("b", 1.8, 3.2, "Nobody hears that anymore"),
      cue("c", 5, 5.9, "Afterwards"),
    ],
    clips: [clip("one", 1, 6), clip("two", 0, 2)],
  });
  await openVoice(page);
  await talk(page, 2.8);
  await expect(dialog(page)).toContainText(
    "What was said there can hardly be heard anymore, so its caption goes. “Second” shows some of these moments, too, so your voice is heard there as well.",
  );
  await add(page);
  await button(page, "Transcript").click();
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "Afterwards",
  );
  await expect(page.locator(".editor")).toContainText(
    "Your voice-over has no captions yet.",
  );
  await button(page, "Add them").click();
  await expect(button(page, "Only your voice-over")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Download model & transcribe").click();
  const { duration, excerpt } = await speech.asked();
  expect(duration).toBe(6);
  near(excerpt!.stretches[0].from.start, 1.3);
  await speech.finish();
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "Look at this.",
  );
  await expect(page.locator(".editor")).not.toContainText("no captions yet");
  const { cues, voiceOver, fileName } = await backup(page);
  expect(cues.map(({ text }) => text)).toEqual([
    "Before",
    "Look at this.",
    "Afterwards",
  ]);
  near(cues[1].start, 1.6, 0.15);
  expect(fileName).toBe("test-video with voice-over.mp4");
  expect(voiceOver!.bytes).toBeGreaterThan(0);
});

test("only the file with the voice brings it back", async ({ page }) => {
  test.setTimeout(90_000);
  await microphone(page, [[[0.4, 1.35]]]);
  await open(page);
  await openVoice(page);
  await talk(page, 1.6);
  await add(page);
  const video = await saveVideo(page);
  const remove = async () => {
    await expect(page.getByText("Saved on this device")).toBeVisible();
    await fromMenu(page, "Device storage");
    await button(page, "Remove video copy").click();
    await expect(page.getByRole("dialog")).toContainText(
      "No other file has your voice-over in it, so save the video first.",
    );
    await button(page, "Remove stored video").click();
    await button(page, "Close dialog").click();
  };
  const attach = (name: string, file: string) =>
    readFile(file).then((buffer) =>
      page.getByLabel("Reattach source video", { exact: true }).setInputFiles({
        ...{ name, buffer, mimeType: "video/mp4" },
      }),
    );
  await remove();
  await expect(page.locator(".missing-media")).toContainText(
    "Attach test-video with voice-over.mp4 to preview and export this project. Without that file, the original video has everything but your voice-over.",
  );
  // The same file, whatever it is called now.
  await attach("Trip final.mp4", video.path);
  await expect(toast(page)).toContainText("Source video attached.");
  await remove();
  await attach("test-video.mp4", VIDEO);
  await expect(toast(page)).toContainText(
    "Source video attached, but without your voice-over. Only the file that ClipRune made has it.",
  );
  const { voiceOver, fileName } = await backup(page);
  expect({ voiceOver, fileName }).toEqual({
    ...{ voiceOver: undefined, fileName: "test-video.mp4" },
  });
});

test("somebody can read what they say, on a phone as well", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await microphone(page, [[[0.4, 3.35]]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style" })
    .click();
  await openVoice(page);
  await showColors(page, "dark");
  await expectAccessible(page, "dialog");
  await dialog(page).getByText("Read from a script").click();
  await dialog(page)
    .getByLabel("Script", { exact: true })
    .fill("This is where it all began, on a cold morning by the sea.");
  await button(dialog(page), "Record").click();
  await expect(clock(page)).toBeVisible();
  const script = dialog(page).getByRole("region", { name: "Your script" });
  await expect(script).toBeInViewport({ ratio: 0.9 });
  await expect(button(dialog(page), "Stop")).toBeInViewport({ ratio: 1 });
  await expect(dialog(page).getByLabel("Microphone")).toBeHidden();
  await expect(clock(page)).toHaveText("00:03");
  await button(dialog(page), "Stop").click();
  await expect(takes(page)).toHaveCount(1);
  await expect(script).toBeHidden();
  // Now it matters what was said, and no longer what there is to read.
  await expect(place(page)).toBeInViewport({ ratio: 1 });
  await expect(dialog(page).getByLabel("Script", { exact: true })).toBeHidden();
  const overflow = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    const dialog = document.querySelector("dialog")!;
    return [scrollWidth - clientWidth, dialog.scrollWidth - dialog.clientWidth];
  });
  expect(overflow).toEqual([0, 0]);
  await expectAccessible(page, "dialog");
  await showColors(page, "light");
  await expectAccessible(page, "dialog");
});
