import { expect, test, type Page, type TestInfo } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { createProject, type Clip, type Project } from "../src/lib/types";
import {
  asked,
  fakeFaceWorkers,
  faceWorkers,
  letGo,
  showPeople,
  tell,
  type Somebody,
} from "./helpers/face-worker";

/** Two people at the sides of a wide picture, who take turns every 3 seconds. */
const TWO: Somebody[] = [
  {
    path: [
      [0, 160],
      [12, 160],
    ],
    talks: [
      [0, 3],
      [6, 9],
    ],
  },
  {
    path: [
      [0, 800],
      [12, 800],
    ],
    talks: [
      [3, 6],
      [9, 12],
    ],
  },
];
const clips: Clip[] = [
  { id: "one", title: "First talk", start: 0, end: 5 },
  { id: "two", title: "Second talk", start: 6, end: 11 },
  {
    id: "mine",
    title: "Aimed by hand",
    start: 1,
    end: 4,
    appearance: { cropKeyframes: [{ time: 1, x: 12, y: 34 }] },
  },
];

async function setup(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) {
  await fakeFaceWorkers(page);
  // Red on the left, blue on the right, and a tone to have some sound.
  const source = testInfo.outputPath("talk.mp4");
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-f", "lavfi", "-i"],
    "color=c=0xff0000:size=960x540:rate=30:duration=12,drawbox=x=480:y=0:w=480:h=540:color=0x0000ff:t=fill",
    ...["-f", "lavfi", "-i", "sine=frequency=330:duration=12"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"],
    ...["-movflags", "+faststart", source],
  ]);
  const project: Project = {
    ...createProject("Two people", 12, "talk.mp4", 960, 540),
    captionStyle: "none",
    clips,
    ...changes,
  };
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "two.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(source);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  return project;
}

async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}

/** The horizontal focus of a clip at some moment, in percent. */
async function focusAt(page: Page, id: string, time: number) {
  const { clips } = await backup(page);
  const points = clips.find((clip) => clip.id === id)?.appearance
    ?.cropKeyframes;
  return points?.findLast((point) => point.time <= time)?.x;
}

async function side(page: Page) {
  const [red, , blue] = await page
    .locator(".preview-canvas")
    .evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      return Array.from(
        canvas
          .getContext("2d")!
          .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data,
      );
    });
  return red > 200 && blue < 40
    ? "left"
    : blue > 200 && red < 40
      ? "right"
      : "";
}
const toast = (page: Page) => page.locator(".toast");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("all clips follow whoever talks, in one step that can be taken back", async ({
  page,
}, testInfo) => {
  const project = await setup(page, testInfo);
  await button(page, "Layout").click();
  await button(page, "Follow faces in all clips").click();
  // The pictures that several clips share are only looked at once.
  expect(await asked(page, 0)).toEqual([
    { first: 0, last: 25 },
    { first: 30, last: 55 },
  ]);
  await tell(page, 0, { type: "ready" }, { type: "looked" });
  const searching = page.getByText("Looking for faces… 1%");
  await expect(searching.first()).toBeVisible();
  // The editor can be used in the meantime.
  await page.getByLabel("Clip title", { exact: true }).fill("Renamed");
  await showPeople(page, 0, TWO);
  await expect(toast(page)).toContainText(
    "3 clips keep people in the picture now.",
  );
  await letGo(page, 0);
  await expect(searching).toHaveCount(0);
  expect(await focusAt(page, "one", 1)).toBeLessThan(5);
  expect(await focusAt(page, "one", 4.5)).toBeGreaterThan(95);
  expect(await focusAt(page, "two", 7)).toBeLessThan(5);
  expect(await focusAt(page, "two", 10.5)).toBeGreaterThan(95);
  await page.getByLabel("Video playhead").fill("1");
  await expect.poll(() => side(page)).toBe("left");
  await page.getByLabel("Video playhead").fill("4.5");
  await expect.poll(() => side(page)).toBe("right");

  // A second time, there is nothing left to do.
  await button(page, "Follow faces in all clips").click();
  await expect(toast(page)).toContainText(
    "These clips keep people in the picture already.",
  );
  await button(page, "Undo").click();
  const undone = await backup(page);
  expect(undone.clips.map(({ appearance }) => appearance)).toEqual(
    project.clips.map(({ appearance }) => appearance),
  );
  expect(undone.clips[0].title).toBe("Renamed");
  // What was seen is still known, so this takes no other search.
  await button(page, "Follow faces in all clips").click();
  await expect(toast(page)).toContainText("3 clips keep people");
  expect(await faceWorkers(page)).toHaveLength(1);
  await toast(page)
    .getByRole("button", { name: "Keep it as it was", exact: true })
    .click();
  expect((await backup(page)).clips).toEqual(undone.clips);
});

test("the crop goes on following when the shape or the zoom changes", async ({
  page,
}, testInfo) => {
  await setup(page, testInfo);
  await button(page, "Layout").click();
  await button(page, "Follow faces in all clips").click();
  await asked(page, 0);
  await showPeople(page, 0, TWO);
  await expect(toast(page)).toContainText("3 clips keep people");
  await button(page, "All clips").click();

  // A square is 540 pixels wide, so its middle gets to 270 and 690 at most.
  await page.getByRole("button", { name: "1:1 Square" }).click();
  await expect.poll(() => focusAt(page, "one", 1)).toBeLessThan(5);
  expect(await focusAt(page, "one", 4.5)).toBeGreaterThan(95);
  // With all of the picture in sight, there is only one place to be. A face
  // that is twice as big is in the middle of the picture again.
  await page.getByRole("button", { name: "9:16 Reels / Shorts" }).click();
  await page.getByLabel("Zoom", { exact: true }).fill("200");
  const half = 540 * (9 / 16) * 0.25;
  const wanted = ((800 - half) / (960 - 2 * half)) * 100;
  await expect
    .poll(async () => Math.abs((await focusAt(page, "two", 10.5))! - wanted))
    .toBeLessThan(2);
  expect(await faceWorkers(page)).toHaveLength(1);

  // Somebody knows better for one clip, and keeps what they did.
  await page.getByLabel("Horizontal focus", { exact: true }).fill("50");
  const byHand = (await backup(page)).clips;
  await page.getByRole("button", { name: "1:1 Square" }).click();
  const after = (await backup(page)).clips;
  expect(after[0].appearance).toEqual(byHand[0].appearance);
  expect(after[1].appearance).not.toEqual(byHand[1].appearance);
});

test("a search can be stopped, fail, or find nobody", async ({
  page,
}, testInfo) => {
  const project = await setup(page, testInfo);
  await button(page, "Layout").click();
  const follow = button(page, "Follow faces in all clips");
  await follow.click();
  await asked(page, 0);
  await expect(follow).toHaveCount(0);
  await button(page, "Stop looking for faces").first().click();
  await letGo(page, 0);
  expect((await faceWorkers(page))[0].commands).toEqual(["look", "stop"]);
  await showPeople(page, 0, TWO);
  await expect(follow).toBeVisible();
  expect((await backup(page)).clips).toEqual(project.clips);

  await follow.click();
  await asked(page, 1);
  await tell(page, 1, { type: "failed", message: "No pictures in there." });
  await expect(toast(page)).toContainText("No pictures in there.");
  await expect(follow).toBeVisible();

  await follow.click();
  await asked(page, 2);
  await showPeople(page, 2);
  await expect(toast(page)).toContainText(
    "Nobody was found in these clips. Their crop stays as it is.",
  );
  expect((await backup(page)).clips).toEqual(project.clips);

  // Another video has other people in it.
  await follow.click();
  await expect(toast(page)).toContainText("Nobody was found in these clips.");
  expect(await faceWorkers(page)).toHaveLength(3);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(testInfo.outputPath("talk.mp4"));
  await expect(toast(page)).toContainText("Source video attached.");
  await follow.click();
  expect(await asked(page, 3)).toHaveLength(2);
});

test("polishing a clip aims its crop, too, but not one that somebody aimed", async ({
  page,
}, testInfo) => {
  await setup(page, testInfo);
  await button(page, "Polish all").click();
  // The third clip has a focus point of its own.
  expect(await asked(page, 0)).toEqual([
    { first: 0, last: 25 },
    { first: 30, last: 55 },
  ]);
  await showPeople(page, 0, TWO);
  await expect(toast(page)).toContainText(
    "2 clips keep people in the picture now.",
  );
  expect(await focusAt(page, "one", 4.5)).toBeGreaterThan(95);
  expect(await focusAt(page, "mine", 2)).toBe(12);
  // Both steps can be taken back one by one.
  await button(page, "Undo").click();
  const polished = await backup(page);
  expect(polished.clips[0].appearance?.cropKeyframes).toBeUndefined();
  expect(polished.clips[0].post).toBeDefined();
});

test("taking back a polish calls off its search for faces", async ({
  page,
}, testInfo) => {
  const project = await setup(page, testInfo);
  await button(page, "Polish all").click();
  await asked(page, 0);
  await toast(page)
    .getByRole("button", { name: "Take it back", exact: true })
    .click();
  await letGo(page, 0);
  await showPeople(page, 0, TWO);
  expect((await backup(page)).clips).toEqual(project.clips);
  await expect(page.getByText(/keep people in the picture/)).toHaveCount(0);
});

test("clips from the finder follow faces, unless somebody does not want it", async ({
  page,
}, testInfo) => {
  const cues = Array.from({ length: 12 }, (_, index) => ({
    id: `cue-${index}`,
    start: index,
    end: index + 0.9,
    text: [
      "Why do most people quit after three weeks?",
      "They want results before they have a habit.",
      "Nobody tells them that at the start.",
      "So here is the one rule that changed it for me.",
    ][index % 4],
  }));
  await setup(page, testInfo, { clips: [], cues });
  const find = async (faces: boolean) => {
    await page.getByRole("button", { name: /^Clips \d+$/ }).click();
    await button(page, "Find clips").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "On this device" }).click();
    await dialog.getByRole("button", { name: "Custom", exact: true }).click();
    await dialog.getByLabel("Minimum length").fill("5");
    await dialog.getByLabel("Maximum length").fill("10");
    await dialog
      .getByRole("checkbox", { name: /Keep people in the picture/ })
      .setChecked(faces);
    await dialog.getByRole("button", { name: "Find my clips" }).click();
    await expect(dialog).toHaveCount(0);
  };
  await find(false);
  await expect(button(page, "Clips 1")).toBeVisible();
  expect(await faceWorkers(page)).toEqual([]);
  await button(page, "Undo").click();

  await find(true);
  await expect(button(page, "Clips 1")).toBeVisible();
  await asked(page, 0);
  await showPeople(page, 0, TWO);
  await expect(toast(page)).toContainText(
    "One clip keeps people in the picture now.",
  );
  const [found] = (await backup(page)).clips;
  expect(found.appearance?.cropKeyframes?.length).toBeGreaterThan(1);
  // The choice is remembered, like the others in this dialog.
  await button(page, "Find clips").click();
  await expect(
    page.getByRole("checkbox", { name: /Keep people in the picture/ }),
  ).toBeChecked();
});

test("an export that has not started takes the crop as soon as it is known", async ({
  page,
}, testInfo) => {
  await setup(page, testInfo);
  await button(page, "Layout").click();
  await button(page, "Follow faces in all clips").click();
  await asked(page, 0);
  await page.getByRole("button", { name: "Export clip" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Loading the face model…");
  await expect(dialog).toContainText("or export it as it is");
  await showPeople(page, 0, TWO);
  await expect(dialog.getByText("or export it as it is")).toHaveCount(0);
  // Nothing was exported yet, so there is no older state to speak of.
  await expect(dialog.getByText(/keeps its original/)).toHaveCount(0);
  await dialog.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 50_000 });
  await dialog
    .getByRole("button", { name: "Export video", exact: true })
    .click();
  const file = (await (await pending).path())!;
  const colorAt = (time: number) => {
    const [red, , blue] = execFileSync("ffmpeg", [
      ...["-v", "error", "-ss", String(time), "-i", file],
      ...["-frames:v", "1", "-vf", "crop=2:2:360:640,format=rgb24"],
      ...["-f", "rawvideo", "pipe:1"],
    ]);
    return red > blue ? "left" : "right";
  };
  expect(colorAt(1)).toBe("left");
  expect(colorAt(4.5)).toBe("right");
});

test("the search fits on a phone, and can be followed there", async ({
  page,
}, testInfo) => {
  await setup(page, testInfo);
  await button(page, "Layout").click();
  await button(page, "Follow faces in all clips").click();
  await asked(page, 0);
  await tell(page, 0, { type: "ready" });
  await page.setViewportSize({ width: 390, height: 844 });
  const sections = page.getByRole("navigation", { name: "Editor sections" });
  for (const section of ["Clips", "Style"]) {
    await sections.getByRole("button", { name: section, exact: true }).click();
    const stop = button(page, "Stop looking for faces").filter({
      visible: true,
    });
    await expect(stop).toHaveCount(1);
    expect((await stop.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const { violations } = await new AxeBuilder({ page })
      .include(".editor")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(violations).toEqual([]);
    await page.screenshot({
      path: testInfo.outputPath(`following-${section}.png`),
    });
  }
});
