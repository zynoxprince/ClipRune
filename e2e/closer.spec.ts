import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import type { Clip, Project, Scene } from "../src/lib/types";
import { expectAccessible, showColors } from "./helpers/accessible";
import { colorOf, colors, type Point } from "./helpers/preview-colors";
import { backup, openTalk } from "./helpers/talk";

/**
 * Red, with a small green window. Upright, a frame in the middle just about
 * has the blue line at its left edge.
 */
const FILM = {
  width: 960,
  height: 540,
  boxes: [
    "x=320:y=0:w=30:h=540:color=0x0000ff",
    "x=520:y=150:w=60:h=60:color=0x00ff00",
  ],
};
const clips: Clip[] = [
  { id: "one", title: "First take", start: 1, end: 9 },
  { id: "two", title: "Second take", start: 9, end: 12 },
];
const open = (
  page: Page,
  testInfo: TestInfo,
  { scenes, ...changes }: Partial<Project> & { scenes?: readonly Scene[] } = {},
) =>
  openTalk(
    page,
    testInfo,
    {
      clips: scenes
        ? [{ ...clips[0], appearance: { cropScenes: [...scenes] } }, clips[1]]
        : clips,
      ...changes,
    },
    FILM,
  );
const scenesOf = async (page: Page) =>
  (await backup(page)).clips[0].appearance?.cropScenes;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
/** The button above the preview. */
const closer = (page: Page) => button(page, "Closer from the playhead on");
const isCloser = (page: Page, really = true) =>
  expect(closer(page)).toHaveAttribute("aria-pressed", `${really}`);
const playhead = (page: Page) =>
  page.getByRole("slider", { name: "Video playhead", exact: true });
const list = (page: Page) =>
  page.getByRole("list", { name: "What is seen when" });
const zoom = (page: Page) =>
  page.getByRole("slider", { name: "Zoom", exact: true });
const block = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Timeline" })
    .locator(`[title^="${name}: "]`);
const says = (page: Page, message: string) =>
  expect(page.locator(".toast")).toContainText(message);

/** Where the line is, unless something is seen from closer by. */
const EDGE: Point = [0.03, 0.9];
/** Where the window is as usual. */
const WINDOW: Point = [0.73, 0.333];
const CENTER: Point = [0.5, 0.45];
const looks = (page: Page, places: Point[], expected: string[]) =>
  expect.poll(() => colors(page, ...places)).toEqual(expected);
/** Where that is on the screen. */
async function at(page: Page, [x, y]: Point) {
  const box = (await page.locator(".preview-canvas").boundingBox())!;
  return [box.x + box.width * x, box.y + box.height * y] as const;
}

/** Zooms the picture that the pointer is on. */
async function wheel(page: Page, by: number) {
  await page.mouse.move(...(await at(page, [0.5, 0.5])));
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, by);
  await page.keyboard.up("Control");
}

test("a key zooms in from the playhead on, and out again", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  await isCloser(page, false);
  await playhead(page).fill("3");
  await looks(page, [EDGE, WINDOW], ["blue", "green"]);
  await page.keyboard.press("4");
  await isCloser(page);
  await looks(page, [EDGE], ["red"]);
  await playhead(page).fill("6");
  await isCloser(page);
  await page.keyboard.press("4");
  await isCloser(page, false);
  await looks(page, [EDGE], ["blue"]);

  // It says when, and nothing has changed before that or in other clips.
  await expect(block(page, "Closer")).toHaveCount(1);
  await expect(block(page, "As usual")).toHaveCount(2);
  await playhead(page).fill("2");
  await looks(page, [EDGE], ["blue"]);
  await playhead(page).fill("4");
  await looks(page, [EDGE], ["red"]);
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await isCloser(page, false);
  await looks(page, [EDGE], ["blue"]);
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  const saved = await backup(page);
  expect(saved.cropScenes).toBeUndefined();
  expect(saved.clips.map(({ appearance }) => appearance)).toEqual([
    { cropScenes: [{ time: 3, only: 0, zoom: 135 }, { time: 6 }] },
    undefined,
  ]);

  // Each of them was a step of its own.
  await button(page, "Undo").click();
  await playhead(page).fill("7");
  await isCloser(page);
  await button(page, "Undo").click();
  await isCloser(page, false);
  await expect(button(page, "Undo")).toBeDisabled();
});

test("a double click zooms in on what is there", async ({ page }, testInfo) => {
  await open(page, testInfo);
  await playhead(page).fill("4");
  await looks(page, [CENTER, WINDOW], ["red", "green"]);
  await page.mouse.dblclick(...(await at(page, WINDOW)));
  await looks(page, [CENTER, EDGE], ["green", "red"]);
  await says(page, "Zoomed in from here on. Do that again to zoom out.");
  // Two clicks would start the clip and stop it a little later.
  await expect(playhead(page)).toHaveValue("4");
  await expect(button(page, "Play")).toBeVisible();
  const [scene, ...others] = (await scenesOf(page))!;
  expect(others).toEqual([]);
  expect(scene).toMatchObject({ time: 4, only: 0, zoom: 135 });
  expect(scene.points).toHaveLength(1);
  await button(page, "Take it back").click();
  await looks(page, [CENTER, EDGE], ["red", "blue"]);
  await expect(button(page, "Undo")).toBeDisabled();

  await page.mouse.dblclick(...(await at(page, WINDOW)));
  await isCloser(page);
  await playhead(page).fill("6");
  await page.mouse.dblclick(...(await at(page, EDGE)));
  await says(page, "Zoomed out from here on.");
  await looks(page, [CENTER, EDGE], ["red", "blue"]);

  // It also works while the clip plays, which it goes on doing.
  await playhead(page).fill("7");
  await button(page, "Play").click();
  await expect
    .poll(async () => +(await playhead(page).inputValue()))
    .toBeGreaterThan(7.2);
  await page.mouse.dblclick(...(await at(page, WINDOW)));
  await isCloser(page);
  await expect(button(page, "Pause")).toBeVisible();
  await button(page, "Pause").click();
  const now = +(await playhead(page).inputValue());
  const last = (await scenesOf(page))!.at(-1)!;
  expect(last.time).toBeGreaterThan(7.2);
  expect(last.time).toBeLessThanOrEqual(now + 0.1);

  // Nothing is changed where the clip does not play.
  await playhead(page).fill("10.5");
  await page.mouse.dblclick(...(await at(page, WINDOW)));
  await says(page, "The selected clip does not play here.");
});

test("two clicks in a row neither start the clip nor complain", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  const play = button(page, "Play");
  for (const clicks of [2, 4]) {
    // The second one comes before the video has begun.
    await play.evaluate((button: HTMLButtonElement, clicks) => {
      for (let click = 0; click < clicks; click++) button.click();
    }, clicks);
    await page.waitForTimeout(400);
    await expect(play).toBeVisible();
    await expect(page.getByText(/Playback could not start/)).toHaveCount(0);
  }
  await play.evaluate((button: HTMLButtonElement) => {
    for (let click = 0; click < 3; click++) button.click();
  });
  await expect
    .poll(async () => +(await playhead(page).inputValue()))
    .toBeGreaterThan(1.3);
  await expect(button(page, "Pause")).toBeVisible();
  await expect(page.getByText(/Playback could not start/)).toHaveCount(0);
});

test("the panel says how close, at what, and since when", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, { frameBackground: "solid" });
  await button(page, "Layout").click();
  await playhead(page).fill("3");
  await expect(list(page)).toHaveCount(0);
  await button(page, "Zoom in from here on").click();
  await expect(list(page).getByRole("listitem")).toHaveText([
    /00:00\.0\s*As usual\s*2\.0 s/,
    /00:02\.0\s*Closer\s*6\.0 s/,
  ]);
  await expect(
    page.getByRole("heading", { name: "From 00:02.0 on" }),
  ).toBeVisible();
  await expect(zoom(page)).toHaveValue("135");
  // The crop that everything has as usual waits for its turn.
  await expect(page.getByLabel("Horizontal focus")).toHaveCount(0);

  await button(page, "All of it").click();
  await expect(list(page)).toContainText("All of it");
  // The line is where it is in the film, between black bars.
  await looks(
    page,
    [
      [0.35, 0.5],
      [0.55, 0.5],
      [0.5, 0.2],
    ],
    ["blue", "red", "mixed"],
  );
  await button(page, "Fill the frame").click();
  await expect(zoom(page)).toHaveValue("100");
  await looks(page, [EDGE, WINDOW], ["blue", "green"]);
  await zoom(page).fill("200");
  await looks(page, [EDGE], ["red"]);

  // Dragging the picture aims only what is seen now.
  const [x, y] = await at(page, [0.5, 0.5]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 400, y, { steps: 6 });
  await page.mouse.up();
  const across = page.getByRole("slider", { name: "Left–right" });
  await expect
    .poll(async () => Number(await across.inputValue()))
    .toBeLessThan(20);
  await across.fill("60");
  await wheel(page, -200);
  await expect
    .poll(async () => Number(await zoom(page).inputValue()))
    .toBeGreaterThan(200);
  await playhead(page).fill("2");
  await looks(page, [EDGE, WINDOW], ["blue", "green"]);
  await expect(page.getByLabel("Horizontal focus")).toHaveValue("50");
  await expect(zoom(page)).toHaveValue("100");

  await playhead(page).fill("4.5");
  await button(page, "Begin at the playhead").click();
  await expect(list(page)).toContainText("00:03.5");
  await button(page, "Hard cut").click();
  await playhead(page).fill("6");
  await button(page, "Zoom out from here on").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await button(page, "Remove the change at 00:05.0").click();
  await says(page, "What was seen before goes on here.");
  await button(page, "Bring it back").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  const saved = await backup(page);
  expect(saved).toMatchObject({ splitChange: "cut", cropX: 50 });
  expect(saved.cropZoom ?? 100).toBe(100);
  const { cropScenes, ...others } = saved.clips[0].appearance!;
  expect(others).toEqual({});
  expect(cropScenes).toEqual([
    {
      ...{ time: 4.5, only: 0, zoom: expect.any(Number) },
      // Zooming keeps what is in the middle there.
      points: [{ time: 3, x: expect.closeTo(60, -1), y: expect.any(Number) }],
    },
    { time: 6 },
  ]);

  await playhead(page).fill("5");
  await button(page, "Back to its usual view").click();
  await expect(list(page)).toHaveCount(0);
  await looks(page, [EDGE, WINDOW], ["blue", "green"]);
});

test("a part of a video that is seen as a whole gets closer", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, { frameMode: "fit", frameBackground: "solid" });
  await button(page, "Layout").click();
  /** Above all of it, in it, and at its left edge. */
  const places: Point[] = [
    [0.55, 0.25],
    [0.55, 0.5],
    [0.35, 0.5],
  ];
  await playhead(page).fill("3");
  await looks(page, places, ["mixed", "red", "blue"]);
  // As usual there is nothing to aim, and nothing to zoom.
  await wheel(page, -300);
  await expect(button(page, "Undo")).toBeDisabled();
  await page.keyboard.press("4");
  await looks(page, places, ["red", "red", "red"]);
  await expect(list(page)).toContainText("Closer");
  const before = Number(await zoom(page).inputValue());
  await wheel(page, -120);
  await expect
    .poll(async () => Number(await zoom(page).inputValue()))
    .toBeGreaterThan(before);

  // Another layout is as many times closer, and still can be changed.
  await button(page, "Fill frame").click();
  await isCloser(page);
  await expect
    .poll(async () => Number(await zoom(page).inputValue()))
    .toBeGreaterThan(200);
  await playhead(page).fill("2");
  await looks(page, [EDGE, WINDOW], ["blue", "green"]);
  await button(page, "Undo").click();
  await looks(page, places, ["mixed", "red", "blue"]);
});

test("a card stays where it is while its picture gets closer", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, {
    ...{ frameMode: "card", cardShape: "1:1", frameBackground: "solid" },
  });
  await playhead(page).fill("3");
  /** How much of a line across the frame has some color. */
  const across = (color: string) =>
    page
      .locator(".preview-canvas")
      .evaluate((element) => {
        const canvas = element as HTMLCanvasElement;
        const { data } = canvas
          .getContext("2d")!
          .getImageData(0, canvas.height * 0.45, canvas.width, 1);
        return Array.from({ length: canvas.width }, (_, x) => [
          ...data.slice(4 * x, 4 * x + 3),
        ]);
      })
      .then((line) => line.filter((rgb) => colorOf(rgb) === color).length);
  await expect.poll(() => across("blue")).toBeGreaterThan(5);
  const [red, blue] = [await across("red"), await across("blue")];
  await page.mouse.dblclick(...(await at(page, [0.5, 0.45])));
  await isCloser(page);
  await expect.poll(() => across("blue")).toBeGreaterThan(blue * 1.2);
  // Together they still are as wide as the card.
  const [closerRed, closerBlue] = [await across("red"), await across("blue")];
  expect(Math.abs(closerRed + closerBlue - red - blue)).toBeLessThan(8);
  // It can be another card meanwhile.
  await button(page, "Layout").click();
  await expect(page.getByLabel("Card size")).toBeVisible();
  await expect(zoom(page)).toBeVisible();
});

test("the file gets closer like the preview", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await open(page, testInfo, {
    frameBackground: "solid",
    scenes: [
      { time: 3, only: 0, zoom: 200, points: [{ time: 3, x: 58, y: 17 }] },
      { time: 5, only: 0, zoom: 10 },
      { time: 7 },
    ],
  });
  await button(page, "Export clip").click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await pending).path())!;
  const [width, height] = [180, 320];
  const frames = execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file],
      ...["-vf", `scale=${width}:${height},format=rgb24`],
      ...["-f", "rawvideo", "pipe:1"],
    ],
    { maxBuffer: 1e9 },
  );
  const size = 3 * width * height;
  expect(frames.length / size).toBe(240);
  const pixel = (frame: number, x: number, y: number) => {
    const from = frame * size + 3 * (y * width + x);
    return colorOf([...frames.subarray(from, from + 3)]);
  };
  /** How much of a frame is green, in shares of it. */
  const green = (frame: number) => {
    let count = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (pixel(frame, x, y) === "green") count++;
    return count / (width * height);
  };
  const usual = (60 * 60) / (540 * 304);
  const close = usual * 4;
  const all = (60 * 60 * (180 / 960) ** 2) / (width * height);
  expect(green(15)).toBeCloseTo(usual, 2);
  // Nothing has begun to move right before the change.
  expect(green(59)).toBeCloseTo(green(15), 3);
  expect(green(90)).toBeCloseTo(close, 2);
  expect(green(119)).toBeCloseTo(close, 2);
  expect(green(150)).toBeCloseTo(all, 2);
  expect(pixel(150, 90, 40)).toBe("mixed");
  expect(green(239)).toBeCloseTo(usual, 2);
  // It gets closer in many small steps, and is there half a second later.
  const steps = Array.from({ length: 17 }, (_, step) => green(60 + step));
  for (const [index, now] of steps.entries())
    if (index) expect(now).toBeGreaterThan(steps[index - 1] - usual * 0.05);
  expect(new Set(steps.map((share) => share.toFixed(4))).size).toBeGreaterThan(
    10,
  );
  expect(steps.at(-1)).toBeCloseTo(close, 2);
});

test("the sample says why it stays as it is", async ({ page }) => {
  await page.goto("/");
  await button(page, "Explore a sample").first().click();
  await expect(page.locator(".preview-canvas")).toBeVisible();
  await expect(closer(page)).toHaveCount(0);
  await page.keyboard.press("4");
  await says(page, "The sample is always seen the same way.");
  await expect(button(page, "Undo")).toBeDisabled();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("two taps zoom in, in both themes", async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, testInfo);
    const pane = (name: string) =>
      page
        .getByRole("navigation", { name: "Editor sections" })
        .getByRole("button", { name, exact: true })
        .click();
    await pane("Preview");
    await playhead(page).fill("4");
    await looks(page, [CENTER, WINDOW], ["red", "green"]);
    const place = await at(page, WINDOW);
    await page.touchscreen.tap(...place);
    await page.touchscreen.tap(...place);
    await looks(page, [CENTER, EDGE], ["green", "red"]);
    await says(page, "Zoomed in from here on.");
    await isCloser(page);
    await expect(playhead(page)).toHaveValue("4");
    const check = async () => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expectAccessible(page, ".editor");
    };
    await check();
    await pane("Style");
    await button(page, "Layout").click();
    await expect(list(page).getByRole("listitem")).toHaveCount(2);
    await expect(button(page, "Zoom out from here on")).toBeVisible();
    await check();
    await showColors(page, "dark");
    await check();
    await pane("Preview");
    await check();
  });
});
