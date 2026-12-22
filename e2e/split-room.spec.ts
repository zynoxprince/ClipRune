import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import type { Clip, Project } from "../src/lib/types";
import { backup, openTalk } from "./helpers/talk";

const clips: Clip[] = [
  { id: "one", title: "First talk", start: 0, end: 3 },
  { id: "two", title: "Second talk", start: 6, end: 9 },
];
/** The left of the video is red and its right is blue, and so are both views. */
const RED_AND_BLUE: Partial<Project> = {
  clips,
  frameMode: "split",
  ...{ splitX: 0, splitZoom: 200, splitX2: 100, splitZoom2: 200 },
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const grip = (page: Page) => page.getByTitle("Drag to give one view more room");
type Point = readonly [x: number, y: number];
const colorOf = ([red, , blue]: readonly number[]) =>
  red > blue ? "red" : "blue";
/** The colors at some places of the preview, in shares of the frame. */
const colors = (page: Page, ...places: Point[]) =>
  page.locator(".preview-canvas").evaluate((element, places) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext("2d")!;
    return places.map(([x, y]) => {
      const [red, , blue] = context.getImageData(
        ...([canvas.width * x, canvas.height * y, 1, 1] as const),
      ).data;
      return red > blue ? "red" : "blue";
    });
  }, places);
/** Where the color changes along the middle of the frame, in percent. */
const line = (page: Page, sideways = false) =>
  page.locator(".preview-canvas").evaluate((element, sideways) => {
    const canvas = element as HTMLCanvasElement;
    const { width, height } = canvas;
    const { data } = canvas
      .getContext("2d")!
      .getImageData(
        ...((sideways
          ? [0, height / 2, width, 1]
          : [width / 2, 0, 1, height]) as [number, number, number, number]),
      );
    const all = data.length / 4;
    const red = (at: number) => data[at * 4] > data[at * 4 + 2];
    for (let at = 1; at < all; at++)
      if (red(at) !== red(0)) return Math.round((at / all) * 1000) / 10;
    return 100;
  }, sideways);
async function drag(page: Page, x: number, y: number) {
  const box = (await grip(page).boundingBox())!;
  const picture = (await page.locator(".preview-canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(picture.x + picture.width / 2, box.y, { steps: 3 });
  await page.mouse.move(
    picture.x + picture.width * x,
    picture.y + picture.height * y,
    { steps: 5 },
  );
  await page.mouse.up();
}
const small = (page: Page) => page.getByLabel("Corner of the small view");

test("a line between both views gives one of them more room", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, RED_AND_BLUE);
  await expect.poll(() => line(page)).toBe(50);
  await button(page, "Layout").click();
  const room = page.getByLabel("Room for the top view");
  await expect(room).toHaveValue("50");
  await expect(button(page, "Two halves")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await drag(page, 0.5, 0.42);
  await expect.poll(() => line(page)).toBeCloseTo(42, 0);
  await expect(room).toHaveValue("42");
  // It lands where the upper view shows a whole screen, if it is close to that.
  await drag(page, 0.5, 0.33);
  await expect.poll(() => line(page)).toBeCloseTo(31.6, 0);
  await expect(button(page, "Wide on top")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Each drag is one step, and nothing else has changed with it.
  await button(page, "Undo").click();
  await expect.poll(() => line(page)).toBeCloseTo(42, 0);
  await button(page, "Undo").click();
  await expect.poll(() => line(page)).toBe(50);
  await expect(button(page, "Undo")).toBeDisabled();
  await button(page, "Redo").click();
  await button(page, "Redo").click();

  await button(page, "Swap the two views").click();
  await expect.poll(() => line(page)).toBeCloseTo(68.4, 0);
  expect(await colors(page, [0.5, 0.5], [0.5, 0.9])).toEqual(["blue", "red"]);
  await expect(button(page, "Wide below")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await room.fill("60");
  await expect.poll(() => line(page)).toBeCloseTo(60, 0);

  // One clip can be different from all others.
  await button(page, "This clip").click();
  await button(page, "Two halves").click();
  await expect.poll(() => line(page)).toBe(50);
  const saved = await backup(page);
  expect(saved.splitShape! || saved.splitShape2!).toBeGreaterThan(0);
  expect(saved.clips[0].appearance).toMatchObject({
    splitShape: 0,
    splitShape2: 0,
  });
  expect(saved.clips[1].appearance).toBeUndefined();
});

test("a small view lies in a corner, in the editor and in the file", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await openTalk(page, testInfo, RED_AND_BLUE);
  await button(page, "Layout").click();
  await button(page, "In a corner").click();
  await expect(grip(page)).toHaveCount(0);
  await expect(small(page)).toHaveValue("top-right");
  const middle: Point = [0.775, 0.22];
  const around: Point[] = [
    [0.5, 0.05],
    [0.5, 0.5],
    [0.5, 0.95],
    [0.55, 0.22],
    [0.98, 0.22],
  ];
  await expect
    .poll(() => colors(page, middle, ...around))
    .toEqual(["blue", ...around.map(() => "red")]);

  // Dragging it aims the small view, and nothing else.
  const picture = (await page.locator(".preview-canvas").boundingBox())!;
  const at = (point: Point): [number, number] => [
    picture.x + picture.width * point[0],
    picture.y + picture.height * point[1],
  ];
  await page.mouse.move(...at(middle));
  await page.mouse.down();
  await page.mouse.move(at(middle)[0] + picture.width, at(middle)[1], {
    steps: 6,
  });
  await page.mouse.up();
  const aimed = await backup(page);
  expect(aimed.splitX2).toBeLessThan(60);
  expect(aimed.splitX).toBe(0);
  await button(page, "Undo").click();

  await small(page).selectOption("bottom-left");
  await page.getByLabel("Size of the small view").fill("50");
  await button(page, "Circle").click();
  const center: Point = [0.295, 0.8 - 0.25 * (9 / 16)];
  // Only a square would reach into its own corner.
  const edge: Point = [0.07, 0.8 - 0.47 * (9 / 16)];
  await expect
    .poll(() => colors(page, middle, center, edge))
    .toEqual(["red", "blue", "red"]);
  await button(page, "Square").click();
  await expect.poll(() => colors(page, center)).toEqual(["blue"]);

  // In a wide frame, nothing is left beside something that is as wide.
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  await expect(button(page, "Wide on top")).toHaveCount(0);
  await expect
    .poll(() => colors(page, [0.17, 0.7], [0.5, 0.5], [0.9, 0.9]))
    .toEqual(["blue", "red", "red"]);
  await button(page, "Two halves").click();
  await expect.poll(() => line(page, true)).toBe(50);
  await drag(page, 0.62, 0.5);
  await expect.poll(() => line(page, true)).toBeCloseTo(62, 0);
  await expect(page.getByLabel("Room for the left view")).toHaveValue("62");
  await button(page, "In a corner").click();

  await page.getByRole("button", { name: "Export clip" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 60_000 });
  await button(page, "Export video").click();
  const file = (await (await pending).path())!;
  const [width, height] = [128, 72];
  const pixels = execFileSync("ffmpeg", [
    ...["-v", "error", "-ss", "1", "-i", file, "-frames:v", "1"],
    ...["-vf", `scale=${width}:${height},format=rgb24`],
    ...["-f", "rawvideo", "pipe:1"],
  ]);
  const inFile = ([x, y]: Point) => {
    const at = 3 * (Math.floor(y * height) * width + Math.floor(x * width));
    return colorOf([...pixels.subarray(at, at + 3)]);
  };
  expect(
    (
      [
        [0.17, 0.7],
        [0.5, 0.5],
        [0.9, 0.9],
        [0.03, 0.5],
      ] as const
    ).map(inFile),
  ).toEqual(["blue", "red", "red", "red"]);
});

test("the room for both views can be changed on a phone", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTalk(page, testInfo, RED_AND_BLUE);
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style", exact: true })
    .click();
  await button(page, "Layout").click();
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
  await button(page, "Wide on top").click();
  await expect.poll(() => line(page)).toBeCloseTo(31.6, 0);
  await check();
  await drag(page, 0.5, 0.6);
  await expect.poll(() => line(page)).toBeCloseTo(60, 0);
  await button(page, "In a corner").click();
  await expect(small(page)).toBeVisible();
  await check();
});
