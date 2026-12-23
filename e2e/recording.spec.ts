import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { drawnDevices, writeOnScreen } from "./helpers/drawn-devices";
import {
  asked,
  faceWorkers,
  fakeFaceWorkers,
  showPeople,
} from "./helpers/face-worker";
import { backup } from "./helpers/talk";

test.use({
  launchOptions: {
    args: [
      // A camera, a microphone and a screen that every machine has.
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Record something new" });
const take = (page: Page) => page.getByLabel("Your recording", { exact: true });
const clock = (page: Page) => dialog(page).getByRole("timer");
/** Waits until a recording is that long. */
const passed = (page: Page, seconds: number) =>
  expect
    .poll(
      async () => Number((await clock(page).textContent())!.split(":")[1]),
      { timeout: 10_000 + seconds * 1_000 },
    )
    .toBeGreaterThanOrEqual(seconds);
/** Opens the dialog and turns on what is to be recorded. */
async function choose(page: Page, kind: RegExp, address = "/") {
  await page.goto(address);
  if (address === "/") await button(page, "Record something").click();
  await dialog(page).getByRole("button", { name: kind }).click();
  await expect(button(page, "Start recording")).toBeEnabled();
}
/** Records without a countdown, for at least this many seconds. */
async function record(page: Page, seconds: number) {
  await button(page, "Off").click();
  await button(page, "Start recording").click();
  await passed(page, seconds);
}
const saved = (page: Page) =>
  expect(page.getByText("Saved on this device")).toBeVisible();

function probe(file: string) {
  const { streams, format } = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        ...["-v", "error", "-of", "json", "-show_entries"],
        ...["stream=codec_type,width,height:format=duration", file],
      ],
      { encoding: "utf8" },
    ),
  ) as {
    streams: { codec_type: string; width?: number; height?: number }[];
    format: { duration: string };
  };
  const of = (type: string) =>
    streams.find(({ codec_type }) => codec_type === type);
  return {
    video: of("video"),
    audio: of("audio"),
    duration: Number(format.duration),
  };
}
/** What a color is closest to. */
const nameOf = ([red, green, blue]: readonly number[]) =>
  green > 150 && red > 150
    ? "white"
    : green > Math.max(red, blue)
      ? "green"
      : red > blue
        ? "red"
        : "blue";
type Point = readonly [x: number, y: number];
/** The colors at some places of the preview, in shares of the frame. */
const colors = async (page: Page, ...places: Point[]) =>
  (
    await page.locator(".preview-canvas").evaluate((element, places) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      return places.map(([x, y]) => [
        ...context.getImageData(
          ...([canvas.width * x, canvas.height * y, 1, 1] as const),
        ).data,
      ]);
    }, places)
  ).map(nameOf);
/** Where the camera's green becomes white in the lower part, in percent. */
const middle = (page: Page) =>
  page.locator(".preview-canvas").evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const { data } = canvas
      .getContext("2d")!
      .getImageData(0, canvas.height * 0.8, canvas.width, 1);
    for (let x = 0; x < canvas.width; x++)
      if (data[x * 4] > 128) return Math.round((x / canvas.width) * 100);
  });

test("a script is read into the camera, and becomes a project", async ({
  page,
}) => {
  await fakeFaceWorkers(page);
  await choose(page, /^Camera/);
  await expect(page.getByLabel("What is being recorded")).toBeVisible();
  await expect(page.getByText("Vertical clips show this part")).toBeVisible();
  await page.getByText("Read from a script").click();
  await page
    .getByLabel("Script", { exact: true })
    .fill("Nobody tells you this! It is about light.");
  await expect(page.getByText(/^8 words take about 00:04/)).toBeVisible();
  await button(page, "3 seconds").click();
  await button(page, "Start recording").click();
  await expect(clock(page)).toHaveText(/^[321]$/);
  await expect(page.getByRole("region", { name: "Your script" })).toBeVisible();
  await passed(page, 1);
  await expect(page).toHaveTitle(/^● 00:0\d Recording · ClipRune$/);
  await button(page, "Pause").click();
  await expect(page).toHaveTitle(/^❚❚ 00:0\d Paused · ClipRune$/);
  // The clock looks a few times a second how long it has been.
  await page.waitForTimeout(500);
  const stopped = await clock(page).textContent();
  await page.waitForTimeout(2_000);
  await expect(clock(page)).toHaveText(stopped!);
  await button(page, "Go on").click();
  await passed(page, 3);
  const ended = await clock(page).textContent();
  await button(page, "Finish").click();
  await expect(take(page)).toBeVisible();
  await expect(dialog(page).getByText("Nobody tells you this!")).toBeVisible();

  const waiting = page.waitForEvent("download");
  await button(page, "Save the file").click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/^Nobody tells you this\.\w+$/);
  const { video, audio, duration } = probe((await file.path())!);
  expect(video!.width! / video!.height!).toBeCloseTo(16 / 9, 1);
  expect(audio).toBeDefined();
  // The break is not in it.
  const shown = Number(ended!.split(":")[1]);
  expect(duration).toBeGreaterThan(shown - 0.5);
  expect(duration).toBeLessThan(shown + 1.7);

  await button(page, "Use this recording").click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Nobody tells you this!",
  );
  await expect(button(page, "Clips 1")).toBeVisible();
  await saved(page);
  await asked(page, 0);
  await showPeople(page, 0);
  // Its captions are going to be written like the script.
  expect((await backup(page)).script).toBe(
    "Nobody tells you this! It is about light.",
  );
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page.locator(".project-card")).toHaveCount(1);
  await expect(page.getByText(/not in a project yet/)).toBeHidden();
});

test("a screen and a camera share every frame, and are exported", async ({
  page,
}) => {
  await fakeFaceWorkers(page);
  await drawnDevices(page);
  await choose(page, /^Screen and camera/);
  await record(page, 3);
  await button(page, "Finish").click();
  await button(page, "Use this recording").click();
  await saved(page);
  const { width, height, cameraAt, duration } = await backup(page);
  expect({ width, height }).toEqual({ width: 2340, height: 900 });
  expect(cameraAt).toBeCloseTo(1440 / 2340, 5);
  // Vertical: all of the screen above, and the camera below.
  const [above, below]: Point[][] = [
    [
      [0.03, 0.2],
      [0.97, 0.2],
    ],
    [
      [0.03, 0.8],
      [0.97, 0.8],
    ],
  ];
  await expect
    .poll(() => colors(page, ...above, ...below))
    .toEqual(["red", "blue", "green", "white"]);
  await expect.poll(() => middle(page)).toBe(50);
  // Somebody sits at the right, and a face on the screen does not matter.
  await asked(page, 0);
  await showPeople(page, 0, [
    { path: [[0, 300] as const, [duration, 300] as const] },
    { path: [[0, 2_250] as const, [duration, 2_250] as const] },
  ]);
  await expect(
    page.getByText("One clip keeps people in the picture now."),
  ).toBeVisible();
  await expect.poll(() => middle(page)).toBeLessThan(45);
  expect(await colors(page, ...above)).toEqual(["red", "blue"]);

  await button(page, "Export clip").click();
  const waiting = page.waitForEvent("download");
  await button(page, "Export video").click();
  const file = (await (await waiting).path())!;
  await expect(page.getByText(/^Your video is ready/)).toBeVisible();
  const made = probe(file);
  expect(made.video).toMatchObject({ width: 720, height: 1280 });
  expect(made.audio).toBeDefined();
  expect(Math.abs(made.duration - duration)).toBeLessThan(0.2);
  const pixel = ([x, y]: Point) =>
    nameOf([
      ...execFileSync("ffmpeg", [
        ...["-v", "error", "-ss", "1", "-i", file, "-frames:v", "1"],
        ...["-vf", `crop=2:2:iw*${x}:ih*${y},scale=1:1,format=rgb24`],
        ...["-f", "rawvideo", "-"],
      ]),
    ]);
  expect([...above, ...below].map(pixel)).toEqual([
    ...["red", "blue", "green", "white"],
  ]);
  await page.getByRole("button", { name: "Close dialog" }).click();

  // Wide: the screen needs all of it, and the camera goes to a corner.
  await button(page, "Layout").click();
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  await expect
    .poll(() => colors(page, [0.03, 0.5], [0.97, 0.2], [0.8, 0.8], [0.94, 0.8]))
    .toEqual(["red", "blue", "green", "white"]);
  await page.getByRole("button", { name: "9:16 Reels / Shorts" }).click();
  // Either of them can have all of the frame, and never a piece of both.
  await button(page, "Fill frame").click();
  await expect
    .poll(() => colors(page, [0.03, 0.5], [0.97, 0.5]))
    .toEqual(["green", "white"]);
  await page
    .getByRole("group", { name: "What fills the picture" })
    .getByText("Screen")
    .click();
  await expect
    .poll(() => colors(page, [0.03, 0.5], [0.97, 0.5]))
    .toEqual(["red", "blue"]);
});

test("whoever records decides whether ClipRune switches the views", async ({
  page,
}) => {
  await fakeFaceWorkers(page);
  await drawnDevices(page);
  const wish = page.getByRole("checkbox", {
    name: /^Switch between screen and camera for me/,
  });
  const somebody = {
    path: [[0, 2_250] as const, [60, 2_250] as const],
    talks: [[0, 60] as const],
  };
  const recordFor = async (seconds: number) => {
    await record(page, seconds);
    await button(page, "Finish").click();
    await expect(take(page)).toBeVisible();
  };
  await choose(page, /^Screen and camera/);
  await recordFor(1);
  await expect(wish).toBeChecked();
  await wish.uncheck();
  await button(page, "Use this recording").click();
  await saved(page);
  await asked(page, 0);
  await showPeople(page, 0, [somebody]);
  await expect(
    page.getByText("One clip keeps people in the picture now."),
  ).toBeVisible();
  const { clips, splitKeyframes } = await backup(page);
  expect(clips[0].appearance?.splitScenes ?? []).toEqual([]);
  expect(
    (clips[0].appearance?.splitKeyframes ?? splitKeyframes)!.length,
  ).toBeGreaterThan(0);

  // It is remembered, and one recording later somebody may think otherwise.
  await page.getByRole("button", { name: "Back to projects" }).click();
  await button(page, "Record something").click();
  await dialog(page)
    .getByRole("button", { name: /^Screen and camera/ })
    .click();
  await expect(button(page, "Start recording")).toBeEnabled();
  await recordFor(10);
  await expect(wish).not.toBeChecked();
  await wish.check();
  await button(page, "Use this recording").click();
  await saved(page);
  await asked(page, 1);
  await showPeople(page, 1, [somebody]);
  await expect(
    page.getByText(
      "One clip keeps people in the picture and switches between its views now.",
    ),
  ).toBeVisible();
  // All of the screen can be read first, and then nothing happens on it.
  expect((await backup(page)).clips[0].appearance?.splitScenes).toMatchObject([
    { time: expect.closeTo(4, 0), only: 1 },
  ]);
});

test("a recorded screen zooms in where something happens", async ({ page }) => {
  await fakeFaceWorkers(page);
  await drawnDevices(page);
  await choose(page, /^Screen A/);
  await record(page, 5);
  await writeOnScreen(page);
  await passed(page, 9);
  await button(page, "Finish").click();
  await expect(
    page.getByRole("checkbox", { name: /^Zoom in where something happens/ }),
  ).toBeChecked();
  await button(page, "Use this recording").click();
  await saved(page);
  await expect(
    page.getByText("One clip zooms in where something happens now."),
  ).toBeVisible();
  // Faces on a screen are part of what somebody shows.
  expect(await faceWorkers(page)).toHaveLength(0);
  const { clips, ...project } = await backup(page);
  expect(project).toMatchObject({ screenOnly: true, frameMode: "fit" });
  const [closer] = clips[0].appearance!.cropScenes!;
  expect(closer).toMatchObject({ only: 0, zoom: expect.any(Number) });
  // It is there right before the first letter.
  expect(closer.time).toBeGreaterThan(3.5);
  expect(closer.time).toBeLessThan(6);
  // The lower right part of the screen is seen.
  const [{ x, y }] = closer.points!;
  expect(x).toBeGreaterThan(50);
  expect(y).toBeGreaterThanOrEqual(50);
});

test("a crash in the middle of a recording takes nothing away", async ({
  page,
  context,
}) => {
  await choose(page, /^Only sound/, "/?record");
  await expect(page).toHaveURL("/");
  await record(page, 5);
  // Nobody is asked anything, as when a browser crashes.
  await page.close();
  page = await context.newPage();
  await page.goto("/");
  await expect(
    page.getByText("Something you recorded is not in a project yet."),
  ).toBeVisible();
  await button(page, "Have a look").click();
  await page.getByRole("button", { name: /^Look at Recording, / }).click();
  await expect(take(page)).toBeVisible();
  await expect
    .poll(() =>
      take(page).evaluate((media) => (media as HTMLMediaElement).duration),
    )
    .toBeGreaterThan(3.5);
  await button(page, "Use this recording").click();
  await expect(page.getByLabel("Project name")).toHaveValue(/^Recording, /);
  await saved(page);
  expect(await backup(page)).toMatchObject({
    audioOnly: true,
    frameMode: "card",
  });
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page.locator(".project-card")).toHaveCount(1);
  await expect(page.getByText(/not in a project yet/)).toBeHidden();
});

test("only somebody who says so twice deletes a recording", async ({
  page,
}) => {
  await choose(page, /^Screen A/);
  await record(page, 1);
  // Closing the dialog ends the recording first.
  await page.keyboard.press("Escape");
  await expect(take(page)).toBeVisible();
  await button(page, "Delete it").click();
  await button(page, "Keep it").click();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await button(page, "Have a look").click();
  const list = page.getByRole("region", { name: "Not in a project yet" });
  await list.getByRole("button", { name: /^Delete Recording, / }).click();
  await button(page, "Delete for good").click();
  await expect(list).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/not in a project yet/)).toBeHidden();
});

test("a recording that does not fit on the disk is not lost by mistake", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "parts")
        throw new DOMException("No room.", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await choose(page, /^Only sound/);
  await record(page, 1);
  await button(page, "Finish").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "There was no room to store all of it",
  );
  await button(page, "Record again").click();
  const warning = page.getByText(/^This recording is gone once you leave it/);
  await expect(warning).toBeVisible();
  await expect(take(page)).toBeVisible();
  await button(page, "Record again").click();
  await record(page, 1);
  await button(page, "Finish").click();
  // The next one is another one.
  await expect(take(page)).toBeVisible();
  await expect(warning).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(warning).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
});

test("devices that do not start leave people where they were", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    };
    navigator.mediaDevices.getDisplayMedia = async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  await page.goto("/");
  await button(page, "Record something").click();
  const kinds = dialog(page);
  const problem = kinds.getByRole("alert");
  await kinds.getByRole("button", { name: /^Camera/ }).click();
  await expect(problem).toContainText(
    "may not use your camera and microphone yet",
  );
  // Whoever closes the browser's list of screens knows why nothing happens.
  await kinds.getByRole("button", { name: /^Screen A/ }).click();
  await expect(problem).toBeHidden();
  await expect(kinds.getByRole("button", { name: /^Camera/ })).toBeVisible();
});

for (const colorScheme of ["light", "dark"] as const)
  test.describe(`on a phone, in the ${colorScheme}`, () => {
    test.use({
      viewport: { width: 390, height: 844 },
      colorScheme,
      contextOptions: { reducedMotion: "reduce" },
    });
    test("everything fits and can be read", async ({ page }) => {
      async function check(stage: string) {
        const { violations } = await new AxeBuilder({ page })
          .exclude("nextjs-portal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(
          violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)]),
          stage,
        ).toEqual([]);
        const wide = await dialog(page).evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        );
        expect(wide, stage).toBeLessThanOrEqual(0);
      }
      await fakeFaceWorkers(page);
      await page.goto("/");
      await button(page, "Record something").click();
      await expect(dialog(page)).toBeVisible();
      await check("choose");
      await dialog(page)
        .getByRole("button", { name: /^Camera/ })
        .click();
      await expect(button(page, "Start recording")).toBeInViewport();
      await page.getByText("Read from a script").click();
      await page
        .getByLabel("Script", { exact: true })
        .fill("One clear idea and a window with soft light. ".repeat(20));
      await check("ready");
      await record(page, 1);
      for (const name of ["Start over", "Pause", "Finish"])
        await expect(button(page, name)).toBeInViewport();
      await check("recording");
      await button(page, "Finish").click();
      await expect(take(page)).toBeVisible();
      await expect(button(page, "Use this recording")).toBeInViewport();
      await check("review");
      await page.keyboard.press("Escape");
      await button(page, "Have a look").click();
      await dialog(page)
        .getByRole("button", { name: /^Delete One clear idea/ })
        .click();
      await check("list");
    });
  });
