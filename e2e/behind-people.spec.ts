import { execFileSync } from "node:child_process";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import {
  createProject,
  type Clip,
  type Project,
  type TextOverlay,
} from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import {
  cutoutWorkers,
  failCutouts,
  fakeCutoutWorkers,
  letCutoutsGo,
} from "./helpers/cutout-worker";
import { drawnSpeaker } from "./helpers/drawn-people";
import { backup, openTalk, restore, type Film } from "./helpers/talk";
import { unfold } from "./helpers/menu";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const behind = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Behind people" })
    .getByRole("button", { name, exact: true });
const letters = (page: Page) =>
  page.getByLabel("Behind people, who cover it then", { exact: true });

/** Somebody in blue, for six of ten seconds, in a red and yellow room. */
const ROOM: Film = {
  ...{ width: 960, height: 540, seconds: 10 },
  boxes: [
    "x=480:y=0:w=480:h=540:color=0xffff00",
    "x=360:y=90:w=240:h=450:color=0x0000ff:enable='lt(t,6)'",
  ],
};
const CLIP: Clip = { id: "one", title: "In a room", start: 0, end: 10 };
/** Two halves, neither of them like anything in the room. */
const BEACH = {
  name: "beach.svg",
  mimeType: "image/svg+xml",
  buffer: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">
      <rect width="800" height="900" fill="#a000a0"/>
      <rect x="800" width="800" height="900" fill="#ffffff"/>
    </svg>`,
  ),
};

const COLORS: Record<string, readonly number[]> = {
  ...{ red: [255, 0, 0], yellow: [255, 255, 0], blue: [0, 0, 255] },
  /** What the room looks like if all of it runs together. */
  orange: [255, 128, 0],
  ...{ "dark red": [102, 0, 0], "dark yellow": [102, 102, 0] },
  ...{ "dark gray": [76, 76, 76], "light gray": [227, 227, 227] },
  ...{ accent: [212, 247, 125], green: [0, 177, 64] },
  ...{ purple: [160, 0, 160], white: [255, 255, 255], black: [0, 0, 0] },
};
const nameOf = (rgb: readonly number[]) =>
  Object.keys(COLORS).find((name) =>
    COLORS[name].every((light, part) => Math.abs(light - rgb[part]) < 24),
  ) ?? `rgb(${rgb.join(", ")})`;

/** Pictures are looked at in this size. */
const [WIDTH, HEIGHT] = [192, 108];
/** The room at the left and at the right, and where somebody is in between. */
const PLACES: readonly Place[] = [
  [0.1, 0.8],
  [0.9, 0.8],
  [0.55, 0.8],
];
/** Red, green and blue of every point in turn. */
type Points = ArrayLike<number>;
type Place = readonly [x: number, y: number];
function colorAt(points: Points, [x, y]: Place) {
  const from = 3 * (Math.floor(y * HEIGHT) * WIDTH + Math.floor(x * WIDTH));
  return [points[from], points[from + 1], points[from + 2]];
}
/** Names what is seen in a picture. */
function describe(points: Points) {
  let [over, beside] = [0, 0];
  for (let y = 0.2; y < 0.6; y += 1 / HEIGHT)
    for (let x = 0.2; x < 0.8; x += 1 / WIDTH) {
      if (nameOf(colorAt(points, [x, y])) !== "white") continue;
      if (Math.abs(x - 0.5) < 0.11) over++;
      else if (Math.abs(x - 0.5) > 0.14) beside++;
    }
  return {
    colors: PLACES.map((place) => nameOf(colorAt(points, place))),
    /** Where letters are: in front of somebody, and next to them. */
    letters: { over: over > 40, beside: beside > 40 },
  };
}
const preview = (page: Page): Promise<Points> =>
  page.locator(".preview-canvas").evaluate(
    (canvas, [width, height]) => {
      const small = new OffscreenCanvas(width, height).getContext("2d")!;
      small.drawImage(canvas as HTMLCanvasElement, 0, 0, width, height);
      const { data } = small.getImageData(0, 0, width, height);
      return [...data].filter((_, part) => part % 4 < 3);
    },
    [WIDTH, HEIGHT],
  );
const seen = async (page: Page) => describe(await preview(page));
const shows = (page: Page, ...colors: string[]) =>
  expect.poll(async () => (await seen(page)).colors).toEqual(colors);
/** What a finished file shows after so many seconds. */
const fileAt = (file: string, seconds: number): Points =>
  execFileSync("ffmpeg", [
    ...["-v", "error", "-ss", String(seconds), "-i", file],
    ...["-frames:v", "1", "-vf", `scale=${WIDTH}:${HEIGHT},format=rgb24`],
    ...["-f", "rawvideo", "-"],
  ]);

const openRoom = (
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
) =>
  openTalk(page, testInfo, { aspect: "16:9", clips: [CLIP], ...changes }, ROOM);
/** Starts an export, whose file may come much later or not at all. */
async function startExport(page: Page, format: string, method: string) {
  await button(page, "Export clip").click();
  const choose = (label: string, value: string) =>
    page.getByLabel(label, { exact: true }).selectOption(value);
  await choose("Video format", format);
  await unfold(page, "If something looks wrong");
  await choose("Export method", method);
  await button(page, "Export video").click();
}

test("whatever is behind somebody can be blurred, dark, gray, a color or a picture", async ({
  page,
}, testInfo) => {
  await fakeCutoutWorkers(page);
  await openRoom(page, testInfo);
  await openTool(page, "Effects");
  await expect(behind(page, "As it is")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await shows(page, "red", "yellow", "blue");
  // Nobody looks for people as long as it makes no difference.
  expect(await cutoutWorkers(page)).toEqual({ all: 0, open: 0 });

  await behind(page, "Blurred").click();
  await shows(page, "orange", "orange", "blue");
  await expect(page.getByLabel("Blur", { exact: true })).toHaveValue("60");
  await behind(page, "Darker").click();
  await shows(page, "dark red", "dark yellow", "blue");
  await page.getByLabel("Darkness", { exact: true }).fill("100");
  await shows(page, "black", "black", "blue");
  await behind(page, "Black & white").click();
  await shows(page, "dark gray", "light gray", "blue");
  await expect(page.getByLabel("Darkness", { exact: true })).toHaveCount(0);
  await behind(page, "Color").click();
  await shows(page, "accent", "accent", "blue");
  await button(page, "Green screen").click();
  await shows(page, "green", "green", "blue");

  const choosing = page.waitForEvent("filechooser");
  await behind(page, "Picture").click();
  await (await choosing).setFiles(BEACH);
  await shows(page, "purple", "white", "blue");
  await expect(page.getByAltText("What is behind people")).toBeVisible();
  const { behindPeople, behindPicture } = await backup(page);
  expect(behindPeople).toBe("picture");
  expect(behindPicture).toMatch(/^data:image\//);

  await button(page, "Remove").click();
  await shows(page, "red", "yellow", "blue");
  await expect(behind(page, "As it is")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, "Undo").click();
  await shows(page, "purple", "white", "blue");
  expect(await cutoutWorkers(page)).toEqual({ all: 1, open: 1 });
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.reload();
  await shows(page, "purple", "white", "blue");
});

test("a moment without anybody stays as it is, unless the room may never be seen", async ({
  page,
}, testInfo) => {
  await fakeCutoutWorkers(page);
  await openRoom(page, testInfo, {
    ...{ behindPeople: "color", behindColor: "#00b140" },
  });
  await shows(page, "green", "green", "blue");
  await page.getByLabel("Video playhead").fill("8");
  await shows(page, "red", "yellow", "yellow");
  await openTool(page, "Effects");
  const always = page.getByLabel("Also where nobody is seen");
  await expect(always).not.toBeChecked();
  await always.check();
  await shows(page, "green", "green", "green");
  await expect(
    page.getByText("The room is never shown as it was recorded."),
  ).toBeVisible();
  await page.getByLabel("Video playhead").fill("2");
  await shows(page, "green", "green", "blue");
});

test("big letters go behind somebody, and in front again", async ({
  page,
}, testInfo) => {
  await fakeCutoutWorkers(page);
  await openRoom(page, testInfo);
  await page.getByLabel("Video playhead").fill("1");
  await openTool(page, "Text");
  await button(page, "Put big letters behind people").click();
  await page.getByLabel("Text on the picture").fill("WE DID IT");
  await page.getByLabel("Video playhead").fill("2");
  await expect
    .poll(async () => (await seen(page)).letters)
    .toEqual({ over: false, beside: true });
  // Only the letters are behind, and nothing else has changed.
  await shows(page, "red", "yellow", "blue");
  await expect(letters(page)).toBeChecked();
  await letters(page).uncheck();
  await expect
    .poll(async () => (await seen(page)).letters)
    .toEqual({ over: true, beside: true });
  await button(page, "Undo").click();
  await expect(letters(page)).toBeChecked();
  await expect
    .poll(async () => (await seen(page)).letters)
    .toEqual({ over: false, beside: true });
  // Where nobody is, all of them can be read.
  await openTool(page, "Effects");
  const [{ texts }] = (await backup(page)).clips;
  expect(texts).toMatchObject([{ text: "WE DID IT", behind: true }]);
});

for (const [way, format, method] of [
  ["in one pass", "mp4", "auto"],
  ["recorded while it plays", "webm", "capture"],
] as const)
  test(`an export ${way} shows the same as the preview`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await fakeCutoutWorkers(page);
    const text: TextOverlay = {
      ...{ id: "t", start: 4, end: 8, text: "WE DID IT", x: 50, y: 30 },
      ...{ size: 18, color: "#ffffff", behind: true },
      style: "shadow",
      font: "anton",
      animation: "none",
    };
    await openRoom(page, testInfo, {
      ...{ behindPeople: "color", behindColor: "#00b140" },
      clips: [{ ...CLIP, start: 4, end: 8, texts: [text] }],
    });
    const waiting = page.waitForEvent("download", { timeout: 60_000 });
    await startExport(page, format, method);
    const file = testInfo.outputPath(`behind.${format}`);
    await (await waiting).saveAs(file);
    expect(describe(fileAt(file, 1))).toEqual({
      colors: ["green", "green", "blue"],
      letters: { over: false, beside: true },
    });
    // Somebody has left the room by now.
    expect(describe(fileAt(file, 3))).toEqual({
      colors: ["red", "yellow", "yellow"],
      letters: { over: true, beside: true },
    });
    await button(page, "Close dialog").click();
    // Only the preview still needs to know where they are.
    await expect
      .poll(async () => (await cutoutWorkers(page)).open)
      .toBeLessThan(2);
  });

test("no room is exported by accident if nobody can be found", async ({
  page,
}, testInfo) => {
  await fakeCutoutWorkers(page, { problem: "People could not be found." });
  await openRoom(page, testInfo, {
    ...{ behindPeople: "color", behindColor: "#00b140" },
  });
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await expect(page.locator(".toast")).toContainText(
    "People could not be found.",
  );
  await shows(page, "red", "yellow", "blue");
  await startExport(page, "mp4", "auto");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("People could not be found.")).toBeVisible();
  await button(page, "Close dialog").click();
  expect(downloads).toEqual([]);

  await openTool(page, "Effects");
  await expect(page.locator(".inspector")).toContainText(
    "People could not be found. Try again",
  );
  await letCutoutsGo(page);
  await page.locator(".toast").getByText("Try again").click();
  await shows(page, "green", "green", "blue");
  await expect(page.getByText("People could not be found.")).toHaveCount(0);
});

test("the preview goes on while everything for it is loading, and an export waits", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await fakeCutoutWorkers(page, { isHeld: true });
  await openRoom(page, testInfo, {
    ...{ behindPeople: "color", behindColor: "#00b140" },
    clips: [{ ...CLIP, end: 2 }],
  });
  await openTool(page, "Effects");
  await expect(page.getByText("Getting ready to find people…")).toBeVisible();
  await shows(page, "red", "yellow", "blue");
  const waiting = page.waitForEvent("download", { timeout: 60_000 });
  await startExport(page, "mp4", "auto");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Getting ready to find people")).toBeVisible();
  await letCutoutsGo(page);
  const file = testInfo.outputPath("late.mp4");
  await (await waiting).saveAs(file);
  // Not even the first picture shows the room.
  expect(describe(fileAt(file, 0)).colors).toEqual(["green", "green", "blue"]);
  await button(page, "Close dialog").click();
  await expect(page.getByText("Getting ready to find people…")).toHaveCount(0);
  await shows(page, "green", "green", "blue");

  // Later on, something can still go wrong.
  await failCutouts(page, "People could not be found.");
  await page.getByLabel("Video playhead").fill("1");
  await expect(page.locator(".toast")).toContainText(
    "People could not be found.",
  );
});

test("one clip can have another background, also from the command menu", async ({
  page,
}, testInfo) => {
  await fakeCutoutWorkers(page);
  await openRoom(page, testInfo, {
    clips: [
      { ...CLIP, end: 2 },
      { ...CLIP, id: "two", title: "Later", start: 2, end: 5 },
    ],
  });
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await openTool(page, "Effects");
  await button(page, "This clip").click();
  const run = async (words: string, name: string) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByLabel("Search commands, clips and captions").fill(words);
    await page.getByRole("option", { name }).click();
  };
  await run("blur behind", "Blur what is behind people");
  await expect(behind(page, "Blurred")).toHaveAttribute("aria-pressed", "true");
  await shows(page, "orange", "orange", "blue");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await shows(page, "red", "yellow", "blue");
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await shows(page, "orange", "orange", "blue");
  const { behindPeople, clips } = await backup(page);
  expect(behindPeople).toBeUndefined();
  expect(clips.map(({ appearance }) => appearance?.behindPeople)).toEqual([
    undefined,
    "blur",
  ]);
  await run("behind as it is", "Show what is behind people as it is");
  await shows(page, "red", "yellow", "blue");
  await run("letters", "Put big letters behind people");
  await expect(letters(page)).toBeChecked();
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`backgrounds can be used by everybody on ${device}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await fakeCutoutWorkers(page);
    await openRoom(page, testInfo);
    if (viewport.width < 760) await button(page, "Style").click();
    await openTool(page, "Effects");
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      for (const kind of ["Blurred", "Color"]) {
        await behind(page, kind).click();
        await expect(
          page.getByText(/^Works best with people up to about 4 meters away/),
        ).toBeVisible();
        await expectAccessible(page, ".inspector");
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });

test("the real engine finds a drawn person, for the preview and for a file", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000);
  const film = await drawnSpeaker(context, testInfo);
  const elsewhere: string[] = [];
  const models: string[] = [];
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.protocol.startsWith("http")) return;
    if (url.origin !== new URL(baseURL!).origin) elsewhere.push(url.href);
    if (/selfie/.test(url.pathname)) models.push(url.pathname);
  });
  const project: Project = {
    ...createProject("Speaker", 3, "speaker.mp4", 960, 540),
    ...{ aspect: "16:9", captionStyle: "none" },
    clips: [{ ...CLIP, end: 3 }],
  };
  await restore(page, project, [film]);
  const person: Record<string, Place> = {
    ...{ hair: [0.5, 0.26], cheek: [0.46, 0.5], neck: [0.5, 0.66] },
    ...{ shirt: [0.5, 0.9], "left shoulder": [0.33, 0.9] },
    "right shoulder": [0.67, 0.9],
  };
  const room: Record<string, Place> = {
    ...{ window: [0.15, 0.3], wall: [0.08, 0.9], corner: [0.95, 0.05] },
    ...{ "over the head": [0.5, 0.08], "next to the neck": [0.66, 0.5] },
  };
  const recorded = await preview(page);
  /** Whatever is not as it should be: people as before, the room in green. */
  const wrong = (points: Points) => [
    ...Object.entries(person).flatMap(([name, place]) => {
      const before = colorAt(recorded, place);
      const now = colorAt(points, place);
      return now.every((light, part) => Math.abs(light - before[part]) < 24)
        ? []
        : `${name}: ${now.join()} instead of ${before.join()}`;
    }),
    ...Object.entries(room).flatMap(([name, place]) => {
      const color = nameOf(colorAt(points, place));
      return color === "green" ? [] : `${name}: ${color}`;
    }),
  ];
  await openTool(page, "Effects");
  await behind(page, "Color").click();
  await button(page, "Green screen").click();
  await expect
    .poll(async () => wrong(await preview(page)), { timeout: 45_000 })
    .toEqual([]);

  const waiting = page.waitForEvent("download", { timeout: 60_000 });
  await startExport(page, "mp4", "auto");
  const file = testInfo.outputPath("speaker-green.mp4");
  await (await waiting).saveAs(file);
  for (const seconds of [0, 1.5, 2.9])
    expect(wrong(fileAt(file, seconds)), `after ${seconds} s`).toEqual([]);
  // Everything comes from here, and nothing is sent anywhere.
  expect([...new Set(models)].toSorted()).toEqual([
    expect.stringMatching(/\/selfie_segmenter\.tflite$/),
    expect.stringMatching(/\/selfie_segmenter_landscape\.tflite$/),
  ]);
  expect(elsewhere).toEqual([]);
});
