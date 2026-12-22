import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import type { Clip } from "../src/lib/types";
import { asked, faceWorkers, showPeople } from "./helpers/face-worker";
import { backup, openTalk, TWO } from "./helpers/talk";

const clips: Clip[] = [
  { id: "one", title: "First talk", start: 0, end: 5 },
  { id: "two", title: "Second talk", start: 6, end: 11 },
];
/** The right one of them leaves after the second second. */
const LEAVES = [
  TWO[0],
  {
    ...TWO[1],
    path: [
      [0, 800],
      [2.4, 800],
    ],
  },
] as const;

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
/** Which side of the video is at the left, middle and right of each half. */
const PLACES = [0.25, 0.75].map((y) => [0.08, 0.5, 0.92].map((x) => [x, y]));
const sideOf = (red: number, blue: number) => (red > blue ? "left" : "right");
const halves = async (page: Page) => {
  const colors = await page
    .locator(".preview-canvas")
    .evaluate((element, places) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      return places.map((row) =>
        row.map(([x, y]) => [
          ...context.getImageData(canvas.width * x, canvas.height * y, 1, 1)
            .data,
        ]),
      );
    }, PLACES);
  return colors.map((row) => row.map(([red, , blue]) => sideOf(red, blue)));
};
const all = (side: string) => [side, side, side];
const [BOTH, LEFT_ALONE] = [
  [all("left"), all("right")],
  [all("left"), all("left")],
];
const BY_HAND = [
  ["left", "left", "right"],
  ["left", "right", "right"],
];
const trackOf = async (page: Page) =>
  (await backup(page)).clips[0].appearance?.splitKeyframes;

test("each half follows one person, and somebody alone has all of it", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips });
  await button(page, "Layout").click();
  await button(page, "Split screen").click();
  await expect.poll(() => halves(page)).toEqual(BY_HAND);
  await button(page, "Frame both halves").click();
  // Only the clip that is open is looked at.
  expect(await asked(page, 0)).toEqual([{ first: 0, last: 25 }]);
  await showPeople(page, 0, LEAVES);
  await expect(toast(page)).toContainText(
    "One clip keeps people in the picture now.",
  );
  await expect.poll(() => halves(page)).toEqual(BOTH);
  const playhead = page.getByLabel("Video playhead");
  await playhead.fill("4");
  await expect.poll(() => halves(page)).toEqual(LEFT_ALONE);
  const { clips: now, splitKeyframes } = await backup(page);
  expect(splitKeyframes).toBeUndefined();
  expect(now[1]).toEqual(clips[1]);

  // The file shows the same.
  await page.getByRole("button", { name: "Export clip" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 50_000 });
  await button(page, "Export video").click();
  const file = (await (await pending).path())!;
  const inFile = (time: number) => {
    const pixels = execFileSync("ffmpeg", [
      ...["-v", "error", "-ss", String(time), "-i", file, "-frames:v", "1"],
      ...["-vf", "scale=72:128,format=rgb24", "-f", "rawvideo", "pipe:1"],
    ]);
    return PLACES.map((row) =>
      row.map(([x, y]) => {
        const at = 3 * (Math.floor(y * 128) * 72 + Math.floor(x * 72));
        return sideOf(pixels[at], pixels[at + 2]);
      }),
    );
  };
  expect(inFile(1)).toEqual(BOTH);
  expect(inFile(4)).toEqual(LEFT_ALONE);
});

test("a half that is not quite right can be dragged, swapped or aimed by hand", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips });
  await button(page, "Layout").click();
  await button(page, "Split screen").click();
  await button(page, "Frame both halves").click();
  await asked(page, 0);
  await showPeople(page, 0, TWO);
  await expect.poll(() => halves(page)).toEqual(BOTH);
  const found = (await trackOf(page))!;
  expect(found.every(({ parts }) => parts.length === 2)).toBe(true);

  const picture = (await page.locator(".preview-canvas").boundingBox())!;
  const [x, y] = [
    picture.x + picture.width * 0.6,
    picture.y + picture.height * 0.7,
  ];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 8 });
  await page.mouse.up();
  const dragged = (await trackOf(page))!;
  expect(dragged.map(({ parts }) => parts[0])).toEqual(
    found.map(({ parts }) => parts[0]),
  );
  for (const [index, { parts }] of dragged.entries())
    expect(parts[1]!.x).toBeLessThan(found[index].parts[1]!.x);
  // All of the drag is one step.
  await button(page, "Undo").click();
  expect(await trackOf(page)).toEqual(found);

  await button(page, "Swap the two views").click();
  await expect.poll(() => halves(page)).toEqual([...BOTH].reverse());
  await button(page, "Undo").click();

  // From here on, each half has its own place and zoom.
  await expect(page.getByLabel("Zoom", { exact: true })).toBeVisible();
  await button(page, "Aim them by hand").click();
  expect(await trackOf(page)).toEqual([]);
  await expect(button(page, "Aim them by hand")).toHaveCount(0);
  await expect.poll(() => halves(page)).toEqual(BOTH);
  const zoom = page.getByLabel("Top zoom");
  expect(Number(await zoom.inputValue())).toBeGreaterThan(140);
  await zoom.fill("100");
  await page.getByLabel("Top left–right").fill("50");
  await expect
    .poll(() => halves(page))
    .toEqual([["left", expect.any(String), "right"], all("right")]);
  expect(await faceWorkers(page)).toHaveLength(1);
});

test("clips that follow people do so in every layout", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, { clips });
  await button(page, "Layout").click();
  await button(page, "Follow faces in all clips").click();
  await asked(page, 0);
  await showPeople(page, 0, TWO);
  await expect(toast(page)).toContainText("2 clips keep people");
  await expect.poll(() => halves(page)).toEqual(LEFT_ALONE);
  // Nobody has to ask for it again, or wait for another search.
  await button(page, "All clips").click();
  await button(page, "Split screen").click();
  await expect.poll(() => halves(page)).toEqual(BOTH);
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect.poll(() => halves(page)).toEqual(BOTH);
  await button(page, "All clips").click();
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  const canvas = page.locator(".preview-canvas");
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        const { width, height } = element as HTMLCanvasElement;
        const context = (element as HTMLCanvasElement).getContext("2d")!;
        return [0.04, 0.25, 0.46, 0.54, 0.75, 0.96].map((x) => {
          const [red, , blue] = context.getImageData(
            ...([width * x, height / 2, 1, 1] as const),
          ).data;
          return red > blue ? "left" : "right";
        });
      }),
    )
    .toEqual([...all("left"), ...all("right")]);
  await expect(
    page.getByText("Both halves keep to their people"),
  ).toBeVisible();
  expect(await faceWorkers(page)).toHaveLength(1);
});

test("both ways to aim a split screen fit on a phone", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTalk(page, testInfo, { clips, frameMode: "split" });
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
  await expect(page.getByLabel("Bottom zoom")).toBeVisible();
  await check();
  await button(page, "Frame both halves").click();
  await asked(page, 0);
  await showPeople(page, 0, TWO);
  await expect(button(page, "Aim them by hand")).toBeVisible();
  await check();
});
