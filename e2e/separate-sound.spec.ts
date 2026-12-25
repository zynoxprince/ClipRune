import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createProject, type Project } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { dropFiles } from "./helpers/drop";
import { CAMERA, filmed, recorded, RECORDER } from "./helpers/recorder";
import { saveVideo } from "./helpers/saved-video";
import { tapSpeakers } from "./helpers/speakers";
import { backup } from "./helpers/talk";

/** Twelve seconds without any sound. */
const SILENT = path.join(process.cwd(), "e2e/fixtures/video-only.mp4");

const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Use a separate recording" });
const rows = (page: Page) =>
  dialog(page)
    .getByRole("list", { name: "Separate recordings" })
    .getByRole("listitem");
const place = (page: Page) =>
  dialog(page).getByLabel("Position in the video", { exact: true });
const pictures = (file: string) =>
  execFileSync("ffmpeg", [
    ...["-v", "error", "-i", file, "-map", "0:v", "-c", "copy"],
    ...["-f", "h264", "-bsf:v", "h264_mp4toannexb", "-"],
  ]);

/** Opens a talk of twelve seconds that is worked on already. */
async function open(page: Page, film: string, changes: Partial<Project> = {}) {
  const project: Project = {
    ...createProject("Talk", 12, path.basename(film), 320, 180),
    clips: [{ id: "one", title: "First", start: 1, end: 6 }],
    cues: [{ id: "a", start: 1, end: 3, text: "Can you hear me?" }],
    ...changes,
  };
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "talk.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Talk");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(film);
  await expect(page.getByText("Source video attached.")).toBeVisible();
}
/** Goes where a recording is chosen, which begins with choosing one. */
async function openTool(page: Page, files: readonly string[]) {
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Sound", exact: true })
    .click();
  const asked = page.waitForEvent("filechooser");
  await button(page, "Use a separate recording").click();
  await (await asked).setFiles([...files]);
}
async function use(page: Page, word = "video") {
  await button(dialog(page), "Use this sound").click();
  await expect(toast(page)).toContainText(
    `This ${word} has its new sound now.`,
    { timeout: 30_000 },
  );
  await expect(dialog(page)).toBeHidden();
}

test("a recorder takes the place of the camera's microphone", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const heard = await tapSpeakers(page);
  // It was on three seconds before the camera, and beeps while that is.
  const film = await filmed(testInfo, [3, 15]);
  await open(page, film);
  await openTool(page, [await recorded(testInfo, [0, 20], [7, 8])]);
  await expect(rows(page)).toContainText("Fits the whole video.");
  await expect(dialog(page)).toContainText(
    "Press play, and switch between both sounds to compare them.",
  );

  const video = page.locator("video.source-video");
  /** The most that is heard of the beep, and whether the video is silent. */
  const listen = async () => {
    let most = -200;
    await place(page).fill("3.8");
    await button(dialog(page), "Play").click();
    await expect
      .poll(
        async () => {
          most = Math.max(most, await heard(RECORDER));
          return Number(await place(page).inputValue());
        },
        { intervals: [50] },
      )
      .toBeGreaterThan(4.8);
    const isMuted = await video.evaluate(
      (video: HTMLVideoElement) => video.muted,
    );
    await button(dialog(page), "Pause").click();
    return { most, isMuted };
  };
  const now = await listen();
  expect(now.isMuted).toBe(true);
  expect(now.most).toBeGreaterThan(-55);
  await button(dialog(page), "As it was").click();
  const before = await listen();
  expect(before.isMuted).toBe(false);
  expect(before.most).toBeLessThan(now.most - 40);
  // At the end, there is nothing left to hear.
  await place(page).fill("12");
  await button(dialog(page), "Play").click();
  await expect
    .poll(async () => Number(await place(page).inputValue()))
    .toBeLessThan(6);
  await button(dialog(page), "Pause").click();

  // Whoever moves it begins where it was found.
  await button(dialog(page), "Place it by hand").click();
  const begins = dialog(page).getByLabel("ZOOM0003.wav start seconds");
  await expect(begins).toHaveValue(/^-(3|2\.99|3\.01)$/);
  // The link is gone, but somebody with a keyboard is still there.
  await expect(rows(page)).toBeFocused();
  await begins.fill("1");
  await button(dialog(page), "Back to where it fits").click();
  await expect(rows(page)).toContainText("Fits the whole video.");
  await expect(rows(page)).toBeFocused();
  // Otherwise nobody could choose the same file again.
  await expect(
    dialog(page).getByLabel("Recordings", { exact: true }),
  ).toHaveValue("");

  await use(page);
  const written = await saveVideo(page);
  expect(written.name).toBe("camera with separate sound.mp4");
  const [sound, former] = [written.path, film].map(decodeSound);
  expect(Math.abs(sound.seconds - former.seconds)).toBeLessThan(0.05);
  // Nobody hears the camera anymore.
  expect(former.level(CAMERA, 1, 11)).toBeGreaterThan(-35);
  expect(sound.level(CAMERA, 1, 11)).toBeLessThan(-60);
  const beep = sound.level(RECORDER, 4.1, 4.9);
  expect(beep).toBeGreaterThan(-40);
  // It begins and ends when it did, to a few thousandths of a second.
  expect(sound.level(RECORDER, 4.005, 4.055)).toBeGreaterThan(beep - 4);
  expect(sound.level(RECORDER, 3.945, 3.995)).toBeLessThan(beep - 15);
  expect(sound.level(RECORDER, 4.945, 4.995)).toBeGreaterThan(beep - 4);
  expect(sound.level(RECORDER, 5.005, 5.055)).toBeLessThan(beep - 15);
  expect(pictures(written.path).equals(pictures(film))).toBe(true);

  // Everything that somebody has made is still there.
  const { clips, cues, separateSound } = await backup(page);
  expect(clips).toMatchObject([{ title: "First", start: 1, end: 6 }]);
  expect(cues).toMatchObject([{ start: 1, end: 3, text: "Can you hear me?" }]);
  expect(separateSound!.bytes).toBe((await readFile(written.path)).length);
  // One step back, and it is the same file as before.
  await button(page, "Undo").click();
  const back = await saveVideo(page);
  expect(back.name).toBe("camera.mp4");
  expect((await readFile(back.path)).equals(await readFile(film))).toBe(true);
});

test("both files can be imported at once", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles([
      await recorded(testInfo, [0, 11], [5, 6]),
      await filmed(testInfo, [3, 15]),
    ]);
  await expect(rows(page)).toContainText(/Fits from 00:00\.0 to 00:0[78]\.\d/);
  await expect(dialog(page)).toContainText(
    /The new sound covers 00:0[78]\.\d of 00:12\.0\. The rest keeps its own\./,
  );
  await use(page);
  await expect(button(toast(page), "Add captions")).toBeVisible();
  await expect(page.getByLabel("Project name")).toHaveValue("camera");
  const sound = decodeSound((await saveVideo(page)).path);
  expect(sound.level(RECORDER, 2.1, 2.9)).toBeGreaterThan(-40);
  expect(sound.level(CAMERA, 0.2, 7)).toBeLessThan(-60);
  // The recorder was off before the camera was.
  expect(sound.level(CAMERA, 9, 11.8)).toBeGreaterThan(-35);
});

test("one recorder can belong to several videos", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  // A search that knows where one take ends does not have to find it out.
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest: unknown[]) {
      if (message?.type === "fit")
        document.documentElement.dataset.breaks = JSON.stringify(
          message.breaks,
        );
      return Reflect.apply(send, this, [message, ...rest]);
    };
  });
  const zoom = await recorded(testInfo, [0, 32], [3, 4]);
  // Nobody says anything at the end of one and at the beginning of the other.
  const films = [
    await filmed(testInfo, [1, 9], {}, "Take 1.mp4"),
    await filmed(testInfo, [13, 23], { color: "0x0000ff" }, "Take 2.mp4"),
  ];
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles([zoom, ...films]);
  const several = page.getByRole("dialog", { name: "Several videos at once" });
  const beside = several
    .getByRole("list", { name: "Separate recording" })
    .getByRole("listitem");
  await expect(
    several
      .getByRole("list", { name: "Your videos in this order" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  await expect(beside).toContainText("ZOOM0003.wav");
  await expect(several).toContainText(
    "Next, ClipRune finds out where it belongs, and its sound takes the place of the camera’s.",
  );
  await button(several, "A project for each").click();
  await expect(several).toContainText(
    "Projects do not share recordings. Open the one that it belongs to later, and use it there in the Sound tool.",
  );
  await button(several, "Leave out ZOOM0003.wav").click();
  await expect(beside).toHaveCount(0);
  await dropFiles(page, [zoom]);
  await expect(beside).toHaveCount(1);
  await button(several, "One clip of all").click();
  await button(several, "Create project").click();
  await expect(rows(page)).toContainText(
    "Fits in 2 places between 00:00.0 and 00:18.0.",
    { timeout: 30_000 },
  );
  const breaks = await page
    .locator("html[data-breaks]")
    .getAttribute("data-breaks");
  expect(JSON.parse(breaks!)).toEqual([expect.closeTo(8, 1)]);
  // One take ends exactly where the next one begins, not in some pause.
  for (const times of ["00:00.0 – 00:08.0", "00:08.0 – 00:18.0"])
    await expect(
      dialog(page).getByTitle(`ZOOM0003.wav: ${times}`),
    ).toBeVisible();
  await use(page);
  const sound = decodeSound((await saveVideo(page)).path);
  expect(sound.level(RECORDER, 2.1, 2.9)).toBeGreaterThan(-40);
  expect(sound.level(CAMERA, 0.2, 17.8)).toBeLessThan(-60);
  expect((await backup(page)).clips).toMatchObject([{ start: 0, end: 18 }]);
});

test("a recorder can come along with another video", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await open(page, await filmed(testInfo, [3, 15]));
  const zoom = await recorded(testInfo, [0, 30], [6, 7]);
  const videos = page.getByRole("dialog", { name: "Videos in this project" });
  const add = async (files: string[]) => {
    const asked = page.waitForEvent("filechooser");
    await page
      .getByRole("region", { name: "Clips and transcript" })
      .getByRole("button", { name: /^Add videos/ })
      .click();
    await (await asked).setFiles(files);
  };
  // Without a new video, there is nothing to put together before.
  await add([zoom]);
  await expect(
    videos.getByRole("list", { name: "Separate recording" }),
  ).toContainText("ZOOM0003.wav");
  await button(videos, "Use the recording").click();
  await expect(rows(page)).toContainText("Fits the whole video.");
  await button(dialog(page), "Cancel").click();
  await add([zoom, await filmed(testInfo, [18, 26], {}, "Take 2.mp4")]);
  await button(videos, "Add 1 video").click();
  await expect(rows(page)).toContainText(
    "Fits in 2 places between 00:00.0 and 00:20.0.",
    { timeout: 30_000 },
  );
  await expect(toast(page)).toContainText(
    "Added one video, with a clip of its own.",
  );
  await use(page);
  const { fileName, clips, cues } = await backup(page);
  expect(fileName).toBe("camera and 1 more with separate sound.mp4");
  expect(clips).toMatchObject([{ title: "First" }, { start: 12, end: 20 }]);
  expect(cues).toHaveLength(1);
  const sound = decodeSound((await saveVideo(page)).path);
  expect(sound.level(RECORDER, 3.1, 3.9)).toBeGreaterThan(-40);
  expect(sound.level(CAMERA, 0.2, 19.8)).toBeLessThan(-60);
});

test("a recording can be placed by hand", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await open(page, SILENT, { duration: 12 });
  await openTool(page, [await recorded(testInfo, [0, 4], [1, 2])]);
  await expect(dialog(page)).toContainText(
    "This video has no sound to compare a recording with. Drag it to where it belongs: a clap that is seen and heard helps.",
  );
  await expect(
    dialog(page).getByRole("group", { name: "The video’s own sound" }),
  ).toHaveCount(0);
  const begins = dialog(page).getByLabel("ZOOM0003.wav start seconds");
  await expect(begins).toHaveValue("0");
  await begins.fill("2");
  const block = dialog(page).getByTitle("ZOOM0003.wav: drag to move");
  const second = (await place(page).boundingBox())!.width / 12;
  const middle = async () => {
    const { x, y, width, height } = (await block.boundingBox())!;
    return [x + width / 2, y + height / 2] as const;
  };
  const [x, y] = await middle();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 3 * second, y, { steps: 4 });
  // Somebody thinks better of it.
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(begins).toHaveValue("2");
  await expect(dialog(page)).toBeVisible();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 3 * second, y, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs(Number(await begins.inputValue()) - 5))
    .toBeLessThan(0.05);
  // A click on it is a click on the video.
  await page.mouse.click(...(await middle()));
  await expect
    .poll(async () => Math.abs(Number(await place(page).inputValue()) - 7))
    .toBeLessThan(0.2);
  // Four seconds are seen from near, so it can leave the picture and come back.
  await dialog(page).getByRole("button", { name: "Look closer" }).click();
  const { width } = (await place(page).boundingBox())!;
  const [left, top] = await middle();
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(left - 1.2 * width, top, { steps: 4 });
  await expect
    .poll(async () => Number(await begins.inputValue()))
    .toBeLessThan(0.5);
  await page.mouse.move(left - 0.5 * width, top, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs(Number(await begins.inputValue()) - 3))
    .toBeLessThan(0.05);
  await begins.fill("5.5");
  await begins.press("Enter");
  await use(page);
  const sound = decodeSound((await saveVideo(page)).path);
  const beep = sound.level(RECORDER, 6.6, 7.4);
  expect(beep).toBeGreaterThan(-40);
  expect(sound.level(RECORDER, 6.505, 6.555)).toBeGreaterThan(beep - 4);
  expect(sound.level(RECORDER, 6.445, 6.495)).toBeLessThan(beep - 15);
  // There was nothing to hear before, and there is nothing now.
  expect(sound.power(0.5, 5.3)).toBeLessThan(-80);
  expect(sound.power(9.8, 11.8)).toBeLessThan(-80);
});

test("somebody else's recording does not get in by itself", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const broken = testInfo.outputPath("Broken.wav");
  await writeFile(broken, "This is not a sound.");
  const still = testInfo.outputPath("Still.wav");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", "anullsrc=d=5", still],
  ]);
  await open(page, await filmed(testInfo, [3, 15]));
  await openTool(page, [
    await recorded(testInfo, [22, 38], [22, 38], "Other day.wav"),
    ...[broken, still, SILENT],
  ]);
  const row = (name: string) => rows(page).filter({ hasText: name });
  await expect(row("Other day.wav")).toContainText(
    "Nothing in it sounds like this video.",
    { timeout: 30_000 },
  );
  await expect(row("Broken.wav")).toContainText(
    "No sound could be read from this file.",
  );
  for (const silent of ["Still.wav", "video-only.mp4"])
    await expect(row(silent)).toContainText(
      "There is nothing to hear in this file.",
    );
  await expect(button(dialog(page), "Use this sound")).toBeDisabled();
  // Browsers do not play this one, so it gets converted.
  const asked = page.waitForEvent("filechooser");
  await button(dialog(page), "Add another recording").click();
  await (
    await asked
  ).setFiles(await recorded(testInfo, [5, 13], [6, 7], "Lavalier.aiff"));
  await expect(row("Lavalier.aiff")).toContainText(
    /Fits from 00:0[123]\.\d to 00:(09\.\d|10\.0)/,
    { timeout: 60_000 },
  );
  // Only the one that belongs there is heard, on top of what was there.
  await button(dialog(page), "As before").click();
  await use(page);
  const sound = decodeSound((await saveVideo(page)).path);
  expect(sound.level(RECORDER, 3.1, 3.9)).toBeGreaterThan(-45);
  expect(sound.level(RECORDER, 5, 11)).toBeLessThan(-60);
  expect(sound.level(CAMERA, 3, 9)).toBeGreaterThan(-35);
});

test("nothing changes if it does not get to the end", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const film = await filmed(testInfo, [3, 15]);
  await page.addInitScript(() => {
    const { encode } = AudioEncoder.prototype;
    Object.assign(window, { stuck: true });
    // Sound goes in, but none comes out.
    AudioEncoder.prototype.encode = function (data) {
      if (!(window as unknown as { stuck: boolean }).stuck)
        encode.call(this, data);
    };
    const put = IDBObjectStore.prototype.put;
    let videos = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "media" && ++videos === 2)
        throw new DOMException("Storage is full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await open(page, film);
  const zoom = await recorded(testInfo, [0, 20]);
  await openTool(page, [zoom]);
  await expect(rows(page)).toContainText("Fits the whole video.");
  await button(dialog(page), "Place it by hand").click();
  const begins = dialog(page).getByLabel("ZOOM0003.wav start seconds");
  await begins.fill("4");
  await button(dialog(page), "Use this sound").click();
  await expect(dialog(page)).toContainText(
    /Putting the new sound into the video… \d+%/,
  );
  await expect(button(dialog(page), "Use this sound")).toBeDisabled();
  // What is written now does not change anymore.
  await dropFiles(page, [zoom]);
  await expect(rows(page)).toHaveCount(1);
  const block = (await dialog(page)
    .getByTitle("ZOOM0003.wav: drag to move")
    .boundingBox())!;
  const [x, y] = [block.x + block.width / 2, block.y + block.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 150, y, { steps: 4 });
  await page.mouse.up();
  await expect(begins).toHaveValue("4");
  await expect(page).toHaveTitle(/^\d+% Adding the new sound · ClipRune$/);
  await page.keyboard.press("Escape");
  await expect(button(dialog(page), "Use this sound")).toBeEnabled();
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);

  await page.evaluate(() => Object.assign(window, { stuck: false }));
  await button(dialog(page), "Use this sound").click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "There is not enough room for this on your device. Make some in Device storage, then try again.",
    { timeout: 30_000 },
  );
  await button(dialog(page), "Cancel").click();
  await expect(dialog(page)).toBeHidden();
  await expect(button(page, "Undo")).toBeDisabled();
  const { name, path } = await saveVideo(page);
  expect(name).toBe("camera.mp4");
  expect((await readFile(path)).equals(await readFile(film))).toBe(true);
});

test("a dropped sound is music, or what a recorder heard", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await open(page, await filmed(testInfo, [3, 15]));
  const zoom = await recorded(testInfo, [0, 20]);
  await dropFiles(page, [
    await recorded(testInfo, [0, 10], [0, 10], "Our interview.wav"),
  ]);
  await expect(toast(page)).toContainText(
    "“Our interview” plays under every clip.",
  );
  await expect(page.getByLabel("Music track")).toHaveValue(/./);
  await button(toast(page), "Use it as the video’s sound").click();
  await expect(rows(page)).toContainText("Our interview.wav");
  await expect(rows(page)).toContainText("Fits from 00:00.0 to 00:07.0.");
  // It is not music anymore.
  await expect(page.getByLabel("Music track")).toHaveValue("");
  await dropFiles(page, [zoom], () =>
    expect(dialog(page)).toContainText("Drop your recordings here."),
  );
  await expect(rows(page)).toHaveCount(2);
  await button(dialog(page), "Remove Our interview.wav").click();
  await expect(button(dialog(page), "Remove ZOOM0003.wav")).toBeFocused();
  await expect(rows(page)).toContainText("Fits the whole video.");
  await button(dialog(page), "Remove ZOOM0003.wav").click();
  await expect(
    dialog(page).getByRole("button", { name: /^Choose a recording/ }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  // Nobody calls their music like that.
  await dropFiles(page, [zoom]);
  await expect(rows(page)).toContainText("ZOOM0003.wav");
  await expect(page.getByLabel("Music track")).toHaveValue("");
});

test("a podcast can have a better sound, too", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const phone = await recorded(testInfo, [3, 15], [3, 15], "Our podcast.wav");
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(phone);
  await expect(page.getByLabel("Project name")).toHaveValue("Our podcast");
  await dropFiles(page, [await recorded(testInfo, [0, 20], [8, 9])]);
  // It may as well be what comes next.
  const parts = page.getByRole("dialog", {
    name: "Recordings in this project",
  });
  await expect(button(parts, "Add 1 recording")).toBeEnabled();
  await button(
    parts,
    "Use it as a better recording of the same instead",
  ).click();
  await expect(rows(page)).toContainText("Fits the whole recording.");
  await use(page, "recording");
  const { fileName, audioOnly } = await backup(page);
  expect({ fileName, audioOnly }).toEqual({
    ...{ fileName: "Our podcast with separate sound.mp4", audioOnly: true },
  });
  const sound = decodeSound((await saveVideo(page, "recording")).path);
  expect(sound.level(RECORDER, 5.1, 5.9)).toBeGreaterThan(-40);
  expect(sound.level(RECORDER, 7, 11)).toBeLessThan(-60);
});

test("all of it works on a phone, and for everybody", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, await filmed(testInfo, [3, 15]));
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style" })
    .click();
  await openTool(page, []);
  await expect(dialog(page)).toContainText(
    "From a recorder, a phone or a wireless microphone that was on while you filmed.",
  );
  await expectAccessible(page, "dialog");
  const asked = page.waitForEvent("filechooser");
  await dialog(page)
    .getByRole("button", { name: /^Choose a recording/ })
    .click();
  await (
    await asked
  ).setFiles([
    await recorded(testInfo, [0, 20]),
    await recorded(testInfo, [24, 36], [24, 36], "Other day.wav"),
  ]);
  await expect(rows(page).first()).toContainText("Fits the whole video.");
  await expect(rows(page).last()).toContainText("Nothing in it sounds like");
  await button(rows(page).last(), "Place it by hand").click();
  await expect(rows(page).last()).toBeFocused();
  await dialog(page).getByLabel("Other day.wav start seconds").fill("3");
  await button(dialog(page), "Quieter").click();
  await expect(dialog(page).getByLabel("What is left of it")).toHaveValue("20");
  await button(dialog(page), "Look closer").click();
  for (const colors of ["light", "dark"] as const) {
    await showColors(page, colors);
    await expectAccessible(page, "dialog");
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(button(dialog(page), "Use this sound")).toBeInViewport({
    ratio: 1,
  });
  await use(page);
  await expect(button(page, "Export clip")).toBeVisible();
});
