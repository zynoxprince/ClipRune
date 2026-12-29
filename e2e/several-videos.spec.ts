import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { expectAccessible, showColors } from "./helpers/accessible";
import { decodeSound } from "./helpers/decoded-sound";
import { colors, watchColors } from "./helpers/preview-colors";
import { fakeSpeech } from "./helpers/speech";
import { backup, makeFilm, type Film } from "./helpers/talk";
import { newProject } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const list = (page: Page) => page.getByRole("dialog").locator("li");
const names = (page: Page) => list(page).locator("strong");
const toast = (page: Page) => page.locator(".toast");
const titles = (page: Page) =>
  page.getByRole("button", { name: /^CLIP \d+/i }).locator("strong");

const RED: Film = { width: 320, height: 180, seconds: 3, tone: 330 };
const GREEN: Film = { ...RED, color: "0x00ff00", seconds: 2, tone: 550 };
const BLUE: Film = { ...RED, color: "0x0000ff", seconds: 4, tone: 770 };
/** Days at the beach, which nobody has put in order. */
const beach = (testInfo: TestInfo) => [
  makeFilm(testInfo, BLUE, "Beach 10.mp4"),
  makeFilm(testInfo, RED, "Beach 1.mp4"),
  makeFilm(testInfo, GREEN, "Beach 2.mp4"),
];

async function choose(page: Page, files: string[]) {
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(files);
  await expect(page.getByRole("dialog")).toContainText("at once");
  await expect(list(page)).toHaveCount(files.length);
  await expect(page.getByText("Looking into it…")).toHaveCount(0);
}
/** Goes to a moment, and says what color is seen there. */
async function colorAt(page: Page, time: number) {
  await page.getByLabel("Video playhead").fill(String(time));
  const seen = () => colors(page, [0.5, 0.5]);
  await expect.poll(seen).not.toEqual(["mixed"]);
  // The picture of this moment takes a while to come.
  await page.waitForTimeout(250);
  return (await seen())[0];
}

test("several videos become one project with a clip for each", async ({
  page,
}, testInfo) => {
  await choose(page, beach(testInfo));
  await expect(names(page)).toHaveText([
    "Beach 1.mp4",
    "Beach 2.mp4",
    "Beach 10.mp4",
  ]);
  await expect(list(page).nth(1)).toContainText("00:02.0 · 320 × 180");
  await expect(page.getByRole("dialog")).toContainText("3 videos · 00:09");
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText(
    "Your 3 videos are in one project now, with a clip for each of them.",
  );
  await expect(page.getByLabel("Project name")).toHaveValue("Beach");
  await expect(titles(page)).toHaveText(["Beach 1", "Beach 2", "Beach 10"]);

  // Nothing of its neighbors is in the video of the one in the middle.
  await page.getByText("Beach 2", { exact: true }).first().click();
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["green"]);
  const waiting = page.waitForEvent("download");
  await button(page, "Export clip").click();
  await button(page, "Export video").click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("Beach 2.mp4");
  const file = (await download.path())!;
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-of", "json", "-show_format", "-show_streams", file],
      { encoding: "utf8" },
    ),
  );
  expect(Number(probe.format.duration)).toBeCloseTo(2, 1);
  const frames = execFileSync("ffmpeg", [
    ...["-v", "error", "-i", file, "-vf", "scale=1:1", "-f", "rawvideo"],
    ...["-pix_fmt", "rgb24", "-"],
  ]);
  expect(frames.length).toBeGreaterThan(3 * 55);
  for (let at = 0; at < frames.length; at += 3)
    expect(frames[at + 1]).toBeGreaterThan(
      2 * Math.max(frames[at], frames[at + 2]),
    );
  const sound = decodeSound(file);
  expect(sound.level(550, 0.1, 1.9)).toBeGreaterThan(-30);
  for (const tone of [330, 770])
    expect(sound.level(tone, 0, 2)).toBeLessThan(-60);
});

test("videos of one kind are joined without being encoded again", async ({
  page,
}, testInfo) => {
  const files = beach(testInfo);
  await choose(page, files);
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("in one project now");
  const content = await page
    .locator("video.source-video")
    .evaluate(async (video) => {
      const source = await fetch((video as HTMLVideoElement).currentSrc);
      const bytes = new Uint8Array(await source.arrayBuffer());
      let text = "";
      for (const byte of bytes) text += String.fromCharCode(byte);
      return btoa(text);
    });
  const joined = testInfo.outputPath("joined.mp4");
  await fs.writeFile(joined, Buffer.from(content, "base64"));

  type Packet = { codec_type: string; pts_time: string; pos: string };
  const packetsOf = (file: string, ...entries: string[]) =>
    JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-of", "json", "-show_packets", ...entries, file],
        { encoding: "utf8", maxBuffer: 1e8 },
      ),
    ).packets as (Packet & { data_hash: string })[];
  const pictures = (file: string) =>
    packetsOf(file, "-select_streams", "v", "-show_data_hash", "MD5");
  const all = pictures(joined);
  // In the order of the dialog, not in the one in which they were chosen.
  expect(all.map(({ data_hash }) => data_hash)).toEqual(
    [files[1], files[2], files[0]]
      .flatMap(pictures)
      .map(({ data_hash }) => data_hash),
  );
  expect(all).toHaveLength(9 * 30);
  // Players read both side by side, so no part of one is far from the other.
  const packets = packetsOf(joined).sort((a, b) => +a.pos - +b.pos);
  const reached = { video: 0, audio: 0 };
  for (const { codec_type, pts_time } of packets) {
    reached[codec_type as keyof typeof reached] = Number(pts_time);
    expect(Math.abs(reached.video - reached.audio)).toBeLessThan(1.1);
  }
  expect(reached.audio).toBeGreaterThan(8.9);

  const { level } = decodeSound(joined);
  for (const [tone, from, to] of [
    [330, 0, 3],
    [550, 3, 5],
    [770, 5, 9],
  ])
    for (const other of [330, 550, 770]) {
      const heard = level(other, from + 0.05, to - 0.05);
      if (other === tone) expect(heard).toBeGreaterThan(-30);
      else expect(heard).toBeLessThan(-60);
    }
});

test("a clip stops before anything of the next video is seen", async ({
  page,
}, testInfo) => {
  await choose(page, beach(testInfo));
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("in one project now");
  await page.getByText("Beach 2", { exact: true }).first().click();
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["green"]);
  const seen = await watchColors(page);
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await expect(button(page, "Play")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await seen()).toEqual(["green"]);
  await expect(page.getByLabel("Video playhead")).toHaveValue("5");
});

test("their order can be changed before they are put together", async ({
  page,
}, testInfo) => {
  await choose(page, beach(testInfo));
  const dialog = page.getByRole("dialog");
  // With the keyboard, the focus stays with the video that is moved.
  await button(page, "Move Beach 10.mp4 up").focus();
  await page.keyboard.press("Enter");
  await expect(button(page, "Move Beach 10.mp4 up")).toBeFocused();
  await expect(dialog.getByRole("status")).toHaveText(
    "Beach 10.mp4 is number 2 of 3 now.",
  );
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText([
    "Beach 10.mp4",
    "Beach 1.mp4",
    "Beach 2.mp4",
  ]);
  await expect(button(page, "Move Beach 10.mp4 down")).toBeFocused();
  await expect(button(page, "Move Beach 10.mp4 up")).toBeDisabled();

  // A mouse can carry one to its place.
  const from = (await list(page).nth(2).boundingBox())!;
  const to = (await list(page).nth(0).boundingBox())!;
  await page.mouse.move(from.x + 120, from.y + from.height / 2);
  await page.mouse.down();
  for (const share of [0.3, 0.6, 1])
    await page.mouse.move(
      to.x + 120,
      from.y + (to.y - from.y) * share + to.height * 0.3,
    );
  await page.mouse.up();
  await expect(names(page)).toHaveText([
    "Beach 2.mp4",
    "Beach 10.mp4",
    "Beach 1.mp4",
  ]);

  // One can be left out, and others can be added.
  await button(page, "Leave out Beach 10.mp4").click();
  await expect(button(page, "Leave out Beach 1.mp4")).toBeFocused();
  await page
    .getByLabel("Add more videos", { exact: true })
    .setInputFiles(makeFilm(testInfo, BLUE, "Sunset.mp4"));
  await expect(names(page)).toHaveText([
    "Beach 2.mp4",
    "Beach 1.mp4",
    "Sunset.mp4",
  ]);
  for (const theme of ["light", "dark"] as const) {
    await showColors(page, theme);
    await expectAccessible(page, "dialog");
  }

  await button(page, "One clip of all").click();
  await expect(dialog).toContainText("They play one after the other");
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText(
    "Your 3 videos are one after the other now.",
  );
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Beach 2 and 2 more",
  );
  await expect(button(page, "Clips 1")).toBeVisible();
  expect(await colorAt(page, 1.95)).toBe("green");
  expect(await colorAt(page, 2)).toBe("red");
  expect(await colorAt(page, 4.95)).toBe("red");
  expect(await colorAt(page, 5)).toBe("blue");

  // The timeline says where each of them is, also at the pointer.
  const timeline = page.getByRole("region", { name: "Timeline" });
  for (const name of ["Beach 2", "Beach 1", "Sunset"])
    await expect(timeline.getByText(name, { exact: true })).toBeVisible();
  const ruler = (await timeline
    .locator("[class*=ruler]")
    .first()
    .boundingBox())!;
  for (const [time, name] of [
    [1, "Beach 2"],
    [3, "Beach 1"],
    [8, "Sunset"],
  ] as const) {
    await page.mouse.move(ruler.x + (ruler.width * time) / 9, ruler.y + 40);
    await expect(timeline.locator("small")).toHaveText(name);
  }
});

test("one clip of all can fade from one video to the next", async ({
  page,
}, testInfo) => {
  await choose(page, beach(testInfo));
  const between = page.getByRole("group", { name: "Between them" });
  await expect(between).toHaveCount(0);
  await button(page, "One clip of all").click();
  await expect(
    between.getByRole("button", { name: "None", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await between.getByRole("button", { name: "Fade" }).click();
  await expectAccessible(page, "dialog");
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("one after the other now");

  // It can be changed like the one of a reel.
  await button(page, "Effects").click();
  await expect(
    page
      .getByRole("group", { name: "Between moments" })
      .getByRole("button", { name: "Fade" }),
  ).toHaveAttribute("aria-pressed", "true");
  const waiting = page.waitForEvent("download");
  await button(page, "Export clip").click();
  await button(page, "Export video").click();
  const seen = execFileSync("ffmpeg", [
    ...["-v", "error", "-i", (await (await waiting).path())!],
    ...["-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  const brightest = (time: number) => {
    const at = Math.round(time * 30) * 3;
    return Math.max(...seen.subarray(at, at + 3));
  };
  // The first picture of a video is as dark as the last one before it.
  for (const joint of [3, 5]) {
    expect(brightest(joint - 1 / 30)).toBeLessThan(60);
    expect(brightest(joint)).toBeLessThan(60);
    for (const away of [-0.4, 0.4])
      expect(brightest(joint + away)).toBeGreaterThan(200);
  }
  expect(brightest(0)).toBeGreaterThan(200);
});

test("clips of the videos can be made later, too", async ({
  page,
}, testInfo) => {
  await choose(page, beach(testInfo));
  await button(page, "One clip of all").click();
  await button(page, "Create project").click();
  await button(page, "Clips 1").click();
  await button(page, "Delete").click();
  await button(page, "Or make a clip of each video").click();
  await expect(titles(page)).toHaveText(["Beach 1", "Beach 2", "Beach 10"]);
  // There is nothing left to add then.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("clip of each");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Each video has a clip already.");
  // One that is made by hand ends with its video.
  await page.getByLabel("Video playhead").fill("3.5");
  await button(page, "Create a clip manually").click();
  await expect(titles(page)).toHaveCount(4);
  const { clips } = await backup(page);
  expect(clips[3]).toMatchObject({ start: 3.5, end: 4.999 });
});

test("clips and captions stay within one of the videos", async ({
  page,
}, testInfo) => {
  const speech = await fakeSpeech(page, [
    [0.5, 2.5, "Hello from the beach."],
    [2.6, 4.2, "It was a sunny day and we"],
    [4.4, 4.9, "Went swimming."],
    [5.2, 8.8, "Later the sun went down behind the big old lighthouse."],
  ]);
  await choose(page, beach(testInfo));
  await button(page, "Create project").click();
  // The next step is offered right away.
  await button(page, "Add captions").click();
  await button(page, "Transcribe audio").click();
  await button(page, "Download model & transcribe").click();
  await speech.finish();
  await expect(toast(page)).toContainText(/Added \d+ captions/);
  const { cues, clips, parts } = await backup(page);
  expect(parts?.map(({ start }) => start)).toEqual([0, 3, 5]);
  for (const { start, end } of cues)
    for (const joint of [3, 5])
      expect(start >= joint || end < joint).toBe(true);
  expect(clips.map(({ start, end }) => [start, end])).toEqual([
    [0, 2.999],
    [3, 4.999],
    [5, 9],
  ]);

  // Where one ends and the next begins, edges hold on.
  const timeline = page.getByRole("region", { name: "Timeline" });
  const end = timeline.getByRole("slider", { name: "Trim clip end" });
  const track = (await page.getByLabel("Video playhead").boundingBox())!;
  /** Drags the end of the first clip close to a moment. */
  const drag = async (time: number) => {
    const handle = (await end.boundingBox())!;
    const [x, y] = [handle.x, handle.y + 30];
    // The inner edge of the handle is where the clip ends.
    const to = track.x + (track.width * time) / 9;
    await page.mouse.move(x + 1, y);
    await page.mouse.down();
    await page.mouse.move(to - 4, y, { steps: 4 });
    await page.mouse.up();
  };
  await drag(1.5);
  expect((await backup(page)).clips[0].end).toBeLessThan(1.7);
  await drag(3);
  expect((await backup(page)).clips[0].end).toBe(2.999);
});

test("videos that were made in different ways fit together", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await choose(page, [
    makeFilm(testInfo, RED, "1.mp4"),
    makeFilm(testInfo, { ...GREEN, width: 180, height: 320 }, "2.mp4"),
    makeFilm(testInfo, { ...BLUE, rate: 25, seconds: 2 }, "3.webm"),
  ]);
  await expect(page.getByRole("dialog")).toContainText(
    "Those of another shape are seen as a whole, on a blurred copy of themselves.",
  );
  await button(page, "One clip of all").click();
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("one after the other now", {
    timeout: 60_000,
  });
  await button(page, "Layout").click();
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  expect(await colorAt(page, 2.9)).toBe("red");
  expect(await colorAt(page, 3)).toBe("green");
  expect(await colorAt(page, 5)).toBe("blue");
});

test("what cannot be used says why, and can be left out", async ({
  page,
}, testInfo) => {
  const [, red] = beach(testInfo);
  const broken = testInfo.outputPath("Broken.mp4");
  await fs.writeFile(broken, "This is not a video.");
  // Nobody can tell from its name that it has no picture.
  const sound = testInfo.outputPath("Interview.webm");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=2"],
    sound,
  ]);
  await choose(page, [red, broken, sound]);
  await expect(list(page).nth(2)).toContainText(
    "There is only sound in this one.",
  );
  await expect(button(page, "Create project")).toBeDisabled();
  // On its own, sound is as good as a video.
  await button(page, "A project for each").click();
  await expect(list(page).nth(2)).not.toContainText("only sound");
  await expect(button(page, "Create 3 projects")).toBeDisabled();
  await button(page, "A clip for each").click();
  await button(page, "Leave out what cannot be used").click();
  await expect(names(page)).toHaveText(["Beach 1.mp4"]);
  // A single one is imported like always.
  await expect(button(page, "One clip of all")).toHaveCount(0);
  await button(page, "Create project").click();
  await expect(page.getByLabel("Project name")).toHaveValue("Beach 1");
  await expect(button(page, "Clips 0")).toBeVisible();
});

test("several videos can become a project each", async ({ page }, testInfo) => {
  await choose(page, beach(testInfo));
  await button(page, "A project for each").click();
  await button(page, "Create 3 projects").click();
  await expect(toast(page)).toContainText(
    "Each of your 3 files has a project now.",
  );
  await expect(page.locator(".project-card h2")).toHaveText([
    "Beach 1",
    "Beach 2",
    "Beach 10",
  ]);
  await page.getByText("Beach 2", { exact: true }).click();
  await expect(page.getByLabel("Project name")).toHaveValue("Beach 2");
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["green"]);
});

test("it says how many of them had room", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    let videos = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "media" && ++videos > 1)
        throw new DOMException("Storage is full", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await choose(page, beach(testInfo));
  await button(page, "A project for each").click();
  await button(page, "Create 3 projects").click();
  await expect(toast(page)).toContainText(
    "Only 1 of your 3 files could be stored on this device. Make room for the others in Device storage.",
  );
  await expect(page.locator(".project-card h2")).toHaveText(["Beach 10"]);
});

test("putting them together can be stopped", async ({ page }, testInfo) => {
  // Pictures go in, but none come out.
  await page.addInitScript(() => {
    VideoEncoder.prototype.encode = () => undefined;
  });
  await choose(page, [
    makeFilm(testInfo, RED, "1.mp4"),
    makeFilm(testInfo, { ...GREEN, width: 180, height: 320 }, "2.mp4"),
  ]);
  await button(page, "Create project").click();
  await expect(
    page.getByText(/^Putting 2 videos together… \d+%$/),
  ).toBeVisible();
  await expect(page).toHaveTitle(/^\d+% Putting videos together · ClipRune$/);
  await expect(button(page, "Leave out 1.mp4")).toBeDisabled();
  await expect(button(page, "One clip of all")).toBeDisabled();
  await button(page, "Cancel").click();
  await expect(page.getByText(/^Putting 2/)).toHaveCount(0);
  await expect(button(page, "Create project")).toBeEnabled();
  await expect(page.getByRole("alert").filter({ hasText: /\w/ })).toHaveCount(
    0,
  );
  await button(page, "Cancel").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".project-card")).toHaveCount(0);
});

test("a restored project gets its videos back, in any order", async ({
  page,
}, testInfo) => {
  const files = beach(testInfo);
  await choose(page, files);
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("in one project now");
  const project = await backup(page);
  await button(page, "Back to projects").click();
  await newProject(page);
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "beach.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const missing = page.locator(".missing-media");
  await expect(missing).toContainText(
    "Beach 1.mp4, Beach 2.mp4, and Beach 10.mp4",
  );
  const attach = page.getByLabel("Reattach source video", { exact: true });
  await attach.setInputFiles(files[1]);
  await expect(toast(page)).toContainText(
    "This project was made of 3 files. Choose all of them at once: Beach 1.mp4, Beach 2.mp4, and Beach 10.mp4.",
  );
  await attach.setInputFiles([files[1], files[2]]);
  await expect(toast(page)).toContainText(
    "Choose all 3 files that this project was made of",
  );
  // One of them has another name by now, but it is just as long.
  const renamed = testInfo.outputPath("A walk.mp4");
  await fs.rename(files[2], renamed);
  await attach.setInputFiles([files[1], files[0], renamed]);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await expect(missing).toHaveCount(0);
  expect(await colorAt(page, 1)).toBe("red");
  expect(await colorAt(page, 3)).toBe("green");
  expect(await colorAt(page, 5)).toBe("blue");
});

test("several recordings of sound become one project", async ({
  page,
}, testInfo) => {
  const files = [440, 880].map((tone, index) => {
    const file = testInfo.outputPath(`Interview ${index + 1}.mp3`);
    execFileSync("ffmpeg", [
      ...["-v", "error", "-y", "-f", "lavfi", "-i"],
      ...[`sine=frequency=${tone}:duration=${2 + index}`, file],
    ]);
    return file;
  });
  await choose(page, files);
  await expect(page.getByRole("dialog")).toContainText(
    "Several recordings at once",
  );
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("Your 2 recordings are in one");
  await expect(titles(page)).toHaveText(["Interview 1", "Interview 2"]);
  await expect(page.getByLabel("Project name")).toHaveValue("Interview");
});

test("several videos can be dropped on the window of a phone, too", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(button(page, "Import a video")).toBeVisible();
  const content = await Promise.all(
    beach(testInfo).map(async (file) => ({
      name: file.split("/").pop()!,
      data: (await fs.readFile(file)).toString("base64"),
    })),
  );
  await page.evaluate((files) => {
    const transfer = new DataTransfer();
    for (const { name, data } of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], name, { type: "video/mp4" }));
    }
    window.dispatchEvent(
      new DragEvent("drop", { dataTransfer: transfer, cancelable: true }),
    );
  }, content);
  await expect(names(page)).toHaveCount(3);
  await expect(page.getByText("Looking into it…")).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement;
      return scrollWidth - clientWidth;
    }),
  ).toBe(0);
  await expectAccessible(page, "dialog");
  await button(page, "Create project").click();
  await expect(toast(page)).toContainText("in one project now");
});
