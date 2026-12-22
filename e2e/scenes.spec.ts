import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import type { Clip, Project, SplitScene } from "../src/lib/types";
import { backup, openTalk } from "./helpers/talk";

/**
 * A red screen with a green window at its upper left, and a blue camera at its
 * side: two pictures in one video, like a recording of both has them.
 */
const FILM = {
  width: 1280,
  height: 480,
  boxes: [
    "x=0:y=0:w=240:h=135:color=0x00ff00",
    "x=800:y=0:w=480:h=480:color=0x0000ff",
  ],
};
const clips: Clip[] = [
  { id: "one", title: "First take", start: 1, end: 9 },
  { id: "two", title: "Second take", start: 9, end: 12 },
];
const TUTORIAL: Partial<Project> = {
  clips,
  cameraAt: 800 / 1280,
  frameMode: "split",
  ...{ splitShape: 800 / 480, splitX: 25, splitX2: 75 },
};
const CAMERA = 1;
const SCREEN = 0;
const open = (page: Page, testInfo: TestInfo, scenes?: SplitScene[]) =>
  openTalk(
    page,
    testInfo,
    scenes
      ? {
          ...TUTORIAL,
          clips: [
            { ...clips[0], appearance: { splitScenes: scenes } },
            clips[1],
          ],
        }
      : TUTORIAL,
    FILM,
  );
const scenesOf = async (page: Page) =>
  (await backup(page)).clips[0].appearance?.splitScenes;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const switcher = (page: Page) =>
  page.getByRole("group", { name: "Views from the playhead on" });
const view = (page: Page, name: string) =>
  switcher(page).getByRole("button", { name, exact: true });
const playhead = (page: Page) =>
  page.getByRole("slider", { name: "Video playhead", exact: true });
const shown = (page: Page, name: string) =>
  expect(view(page, name)).toHaveAttribute("aria-pressed", "true");
/** All that is seen when, as the panel lists it. */
const list = (page: Page) =>
  page.getByRole("list", { name: "What is seen when" });

type Point = readonly [x: number, y: number];
const TOP: Point = [0.6, 0.3];
const MIDDLE: Point = [0.6, 0.5];
const BOTTOM: Point = [0.6, 0.7];
/** Each color that is far from the others, by its strongest part. */
const colorOf = (rgb: readonly number[]) => {
  const [first, second] = [...rgb].sort((a, b) => b - a);
  return first - second < 60
    ? "mixed"
    : (["red", "green", "blue"] as const)[rgb.indexOf(first)];
};
async function colors(page: Page, ...places: Point[]) {
  const found = await page
    .locator(".preview-canvas")
    .evaluate((element, places) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      return places.map(([x, y]) => [
        ...context
          .getImageData(canvas.width * x, canvas.height * y, 1, 1)
          .data.slice(0, 3),
      ]);
    }, places);
  return found.map(colorOf);
}
const looks = (page: Page, ...expected: string[]) =>
  expect
    .poll(() => colors(page, TOP, MIDDLE, BOTTOM))
    .toEqual(expected.length > 1 ? expected : Array(3).fill(expected[0]));

/** A block on the timeline. */
const block = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Timeline" })
    .locator(`[title^="${name}: "]`)
    .first();
/** Drags from one place to where another moment is on the timeline. */
async function dragTo(page: Page, x: number, y: number, time: number) {
  const track = (await playhead(page).boundingBox())!;
  const to = track.x + (time / 12) * track.width;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move((x + to) / 2, y, { steps: 3 });
  await page.mouse.move(to, y, { steps: 5 });
  await page.mouse.up();
}

test("keys switch between both views and one of them", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  await shown(page, "Both");
  await expect
    .poll(() => colors(page, [0.6, 0.2], BOTTOM))
    .toEqual(["red", "blue"]);
  await expect(block(page, "Both")).toHaveCount(0);

  await playhead(page).fill("3");
  await page.keyboard.press("3");
  await shown(page, "Camera");
  await looks(page, "blue");
  await playhead(page).fill("5");
  await page.keyboard.press("2");
  await shown(page, "Screen");
  // All of the screen is seen, on a blurred copy of itself.
  await expect
    .poll(() => colors(page, MIDDLE, [0.15, 0.4], [0.6, 0.1]))
    .toEqual(["red", "green", "red"]);
  await page.keyboard.press("4");
  await expect.poll(() => colors(page, [0.15, 0.4])).toEqual(["red"]);
  await playhead(page).fill("7");
  await page.keyboard.press("1");
  await shown(page, "Both");

  // What was seen before is still seen there, and other clips know nothing.
  await playhead(page).fill("2");
  await shown(page, "Both");
  await playhead(page).fill("4");
  await shown(page, "Camera");
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await shown(page, "Both");
  await expect(list(page)).toHaveCount(0);
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  const saved = await scenesOf(page);
  expect(saved).toMatchObject([
    { time: 3, only: CAMERA },
    { time: 5, only: SCREEN },
    { time: 7 },
  ]);
  expect(saved![1].zoom).toBeGreaterThan(50);
  expect(saved![2].only).toBeUndefined();

  // Every key was a step of its own.
  await playhead(page).fill("8");
  await button(page, "Undo").click();
  await shown(page, "Screen");
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await shown(page, "Camera");
  await button(page, "Undo").click();
  await shown(page, "Both");
  await expect(button(page, "Undo")).toBeDisabled();
});

test("views are switched while the clip plays", async ({ page }, testInfo) => {
  await open(page, testInfo);
  await button(page, "Play").click();
  await expect
    .poll(async () => +(await playhead(page).inputValue()))
    .toBeGreaterThan(1.6);
  await view(page, "Camera").click();
  await shown(page, "Camera");
  await expect
    .poll(async () => +(await playhead(page).inputValue()))
    .toBeGreaterThan(3);
  // Nothing has stopped or went back.
  await expect(button(page, "Pause")).toBeVisible();
  await page.keyboard.press("1");
  await shown(page, "Both");
  await button(page, "Pause").click();
  const [first, second] = (await scenesOf(page))!;
  expect(first).toMatchObject({ only: CAMERA });
  expect(first.time).toBeGreaterThan(1.5);
  expect(first.time).toBeLessThan(2.9);
  expect(second.only).toBeUndefined();
  expect(second.time).toBeGreaterThan(3);
  expect(second.time).toBeLessThan(+(await playhead(page).inputValue()) + 0.1);
});

test("what is seen when is changed in the panel", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, [
    { time: 3, only: SCREEN },
    { time: 6, only: CAMERA },
  ]);
  await button(page, "Layout").click();
  await expect(list(page).getByRole("listitem")).toHaveText([
    /00:00\.0\s*Both\s*2\.0 s/,
    /00:02\.0\s*Screen\s*3\.0 s/,
    /00:05\.0\s*Camera\s*3\.0 s/,
  ]);
  await list(page)
    .getByRole("button", { name: /Screen/ })
    .click();
  await expect(playhead(page)).toHaveValue("3");
  await expect(
    page.getByRole("heading", { name: "Only the screen" }),
  ).toBeVisible();
  const zoom = page.getByRole("slider", { name: "Zoom", exact: true });
  await expect(
    page.getByText("All of it is seen.", { exact: false }),
  ).toBeVisible();
  await button(page, "Fill the frame").click();
  await expect(zoom).toHaveValue("100");
  await looks(page, "red");
  // Dragging the picture aims it, where there is more of it than fits.
  const picture = (await page.locator(".preview-canvas").boundingBox())!;
  await page.mouse.move(picture.x + picture.width / 2, picture.y + 80);
  await page.mouse.down();
  await page.mouse.move(picture.x + picture.width * 2, picture.y + 80, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(() => colors(page, [0.3, 0.1], [0.3, 0.9]))
    .toEqual(["green", "red"]);
  await expect(page.getByRole("slider", { name: "Left–right" })).toHaveValue(
    "0",
  );
  await button(page, "Back to its usual view").click();
  await expect(zoom).not.toHaveValue("100");
  await expect(button(page, "Back to its usual view")).toHaveCount(0);

  await playhead(page).fill("4");
  await button(page, "Zoom in from here on").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(4);
  await expect(list(page)).toContainText("Screen, closer");
  await button(page, "Undo").click();
  await playhead(page).fill("4.5");
  await button(page, "Begin at the playhead").click();
  await expect(list(page)).toContainText("00:03.5");
  await button(page, "Hard cut").click();
  await button(page, "Remove the change at 00:05.0").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await button(page, "Bring it back").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  const saved = await backup(page);
  // How views change is a matter of style. When they change is not.
  expect(saved.splitChange).toBe("cut");
  expect(saved.splitScenes).toBeUndefined();
  expect(saved.clips[0].appearance).toEqual({
    splitScenes: [
      { time: 4.5, only: SCREEN },
      { time: 6, only: CAMERA },
    ],
  });
  expect(saved.clips[1].appearance).toBeUndefined();
});

test("one of both views looks closer while the other one stays", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  await button(page, "Layout").click();
  /** The corner of the screen, its middle, and the camera below. */
  const both = (...expected: string[]) =>
    expect
      .poll(() => colors(page, [0.15, 0.04], [0.5, 0.17], BOTTOM))
      .toEqual(expected);
  const picture = (await page.locator(".preview-canvas").boundingBox())!;
  const drag = async ([x, y]: Point, by: Point) => {
    const from = [
      picture.x + picture.width * x,
      picture.y + picture.height * y,
    ];
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move(
      from[0] + picture.width * by[0],
      from[1] + picture.height * by[1],
      { steps: 6 },
    );
    await page.mouse.up();
  };
  await playhead(page).fill("3");
  await both("green", "red", "blue");
  await page.keyboard.press("4");
  await both("red", "red", "blue");
  await shown(page, "Both");
  await expect(list(page)).toContainText("Both, closer");
  // What it should look at is dragged to where it can be seen well.
  await drag([0.5, 0.17], [0.48, 0.2]);
  await both("green", "green", "blue");
  const aimed = (await scenesOf(page))!;
  expect(aimed).toMatchObject([{ time: 3, closer: SCREEN, zoom: 200 }]);
  expect(aimed[0].points).toHaveLength(1);

  // The camera can be aimed as well, although all of the screen is seen.
  await playhead(page).fill("6");
  await page.keyboard.press("4");
  await both("green", "red", "blue");
  await drag([0.5, 0.6], [-0.3, 0]);
  await expect(
    page.getByRole("slider", { name: "Bottom left–right" }),
  ).not.toHaveValue("50");
  const saved = await backup(page);
  expect(saved.splitX2).toBeGreaterThan(75);
  expect(saved.splitX).toBe(25);
  expect(saved.clips[0].appearance?.splitScenes).toEqual([
    ...aimed,
    { time: 6 },
  ]);

  // The panel says which one it is, and can choose the other one.
  await playhead(page).fill("4");
  const at = page.getByRole("group", { name: "A closer look at" });
  await expect(at.getByRole("button", { name: "Screen" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await at.getByRole("button", { name: "Camera" }).click();
  await both("green", "red", "blue");
  await expect(
    page.getByRole("slider", { name: "Zoom", exact: true }),
  ).toHaveValue("135");
  await button(page, "Back to its usual view").click();
  await expect(list(page)).toHaveCount(0);
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await both("green", "green", "blue");
});

test("changes are dragged and removed on the timeline", async ({
  page,
}, testInfo) => {
  await open(page, testInfo, [
    { time: 3, only: CAMERA },
    { time: 5 },
    { time: 7, only: SCREEN },
  ]);
  const camera = block(page, "Camera");
  const edge = async (side: "start" | "end") => {
    const box = (await camera.locator(`[data-edge="${side}"]`).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await dragTo(page, ...(await edge("end")), 6);
  const [first, second, third] = (await scenesOf(page))!;
  expect([first.time, third.time]).toEqual([3, 7]);
  expect(Math.abs(second.time - 6)).toBeLessThan(0.1);
  // All of it moves, for as long as it was.
  const box = (await camera.boundingBox())!;
  await dragTo(page, box.x + 2 + 14, box.y + box.height / 2, 2.3);
  const moved = (await scenesOf(page))!.map(({ time }) => time);
  expect(moved[0]).toBeLessThan(2.5);
  expect(moved[1] - moved[0]).toBeCloseTo(second.time - 3, 2);
  expect(moved[2]).toBe(7);
  await button(page, "Undo").click();
  await button(page, "Undo").click();
  await expect(button(page, "Undo")).toBeDisabled();

  await camera.click();
  await expect(
    page.getByRole("heading", { name: "Only the camera" }),
  ).toBeVisible();
  await expect(playhead(page)).toHaveValue("3");
  await page.keyboard.press("Delete");
  await expect(
    page.getByText("What was seen before goes on here."),
  ).toBeVisible();
  await expect(camera).toHaveCount(0);
  await expect(page.getByRole("button", { name: /CLIP 01/ })).toBeVisible();
  expect(await scenesOf(page)).toMatchObject([{ time: 7, only: SCREEN }]);
  await button(page, "Bring it back").click();
  await expect(camera).toHaveCount(1);
});

test("the file changes its views like the preview", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await open(page, testInfo, [
    { time: 2, only: CAMERA },
    { time: 4, only: SCREEN },
    { time: 5, only: SCREEN, zoom: 100, points: [{ time: 5, x: 0, y: 50 }] },
    { time: 7 },
  ]);
  await button(page, "Export clip").click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await pending).path())!;
  const [width, height] = [72, 128];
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
  const at = (seconds: number, ...places: Point[]) =>
    places.map(([x, y]) => {
      const from =
        Math.round(seconds * 30) * size +
        3 * (Math.floor(y * height) * width + Math.floor(x * width));
      return colorOf([...frames.subarray(from, from + 3)]);
    });
  const high: Point = [0.6, 0.12];
  const window: Point = [0.15, 0.38];
  const both = ["red", "blue"];
  expect(at(0.5, high, BOTTOM)).toEqual(both);
  // Right before the change nothing has begun to move, and soon all has.
  expect(at(0.95, high, BOTTOM)).toEqual(both);
  expect(at(1.6, high, BOTTOM)).toEqual(["blue", "blue"]);
  expect(at(2.95, high, BOTTOM)).toEqual(["blue", "blue"]);
  expect(at(3.7, MIDDLE, window)).toEqual(["red", "green"]);
  expect(at(4.7, [0.3, 0.1], [0.6, 0.9])).toEqual(["green", "red"]);
  expect(at(6.7, high, BOTTOM)).toEqual(both);
  expect(at(7.9, high, BOTTOM)).toEqual(both);
  // In between, the camera grows until the screen is gone.
  const line = (frame: number) => {
    for (let y = 0; y < height; y++) {
      const from = frame * size + 3 * (y * width + Math.floor(width * 0.6));
      if (colorOf([...frames.subarray(from, from + 3)]) === "blue") return y;
    }
    return height;
  };
  const lines = Array.from({ length: 16 }, (_, index) => line(30 + index));
  expect(lines[0]).toBeGreaterThan(35);
  expect(lines.at(-1)).toBeLessThan(3);
  expect(lines).toEqual([...lines].sort((a, b) => b - a));
  expect(new Set(lines).size).toBeGreaterThan(8);
});

test("the command menu knows the names of the views", async ({
  page,
}, testInfo) => {
  await open(page, testInfo);
  const search = page.getByLabel("Search commands, clips and captions");
  const found = page.getByRole("dialog").getByRole("option");
  await page.keyboard.press("Control+k");
  await search.fill("only camera");
  await expect(found).toHaveText([/Show only the camera from here on/]);
  await page.keyboard.press("Enter");
  await shown(page, "Camera");
  // Without a split screen there is nothing to switch.
  await button(page, "Layout").click();
  await button(page, "Fill frame").click();
  await expect(switcher(page)).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await search.fill("only camera");
  await expect(found).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("3");
  await expect(
    page.getByText("Choose the split screen in Layout first.", {
      exact: false,
    }),
  ).toBeVisible();
});

test("views are switched on a phone, in both themes", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, testInfo);
  await page.setViewportSize({ width: 390, height: 844 });
  await playhead(page).fill("3");
  await view(page, "Camera").click();
  await looks(page, "blue");
  await playhead(page).fill("6");
  await view(page, "Screen").click();
  await expect(button(page, "Play")).toBeInViewport();
  const check = async () => {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const { violations } = await new AxeBuilder({ page })
      .include(".editor")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(violations).toEqual([]);
  };
  await check();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style", exact: true })
    .click();
  await button(page, "Layout").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await check();
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().length))
    .toBe(0);
  await check();
});
