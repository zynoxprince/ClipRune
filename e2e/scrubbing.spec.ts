import { expect, test } from "@playwright/test";
import { showLate } from "./helpers/late-pictures";
import { colors, watchColors } from "./helpers/preview-colors";
import { openTalk } from "./helpers/talk";

/** Three seconds each of red, green and blue. */
const COLORS = {
  width: 640,
  height: 360,
  seconds: 9,
  boxes: [
    "x=0:y=0:w=iw:h=ih:color=0x00ff00:enable='gte(t,3)'",
    "x=0:y=0:w=iw:h=ih:color=0x0000ff:enable='gte(t,6)'",
  ],
};

test("pictures go by while the playhead is dragged", async ({
  page,
}, testInfo) => {
  await openTalk(page, testInfo, {}, COLORS);
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["red"]);
  const seen = await watchColors(page);
  const playhead = page.getByLabel("Video playhead");
  const ruler = page
    .getByRole("region", { name: "Timeline" })
    .locator("[class*=ruler]")
    .first();
  const { x, y, width, height } = (await ruler.boundingBox())!;
  const at = (time: number) => x + (width * time) / 9;
  await page.mouse.move(at(1), y + height / 2);
  await page.mouse.down();
  for (let step = 20; step <= 160; step++)
    await page.mouse.move(at(step / 20), y + height / 2);
  // The last picture is the one of the playhead, wherever others were on time.
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["blue"]);
  await page.mouse.up();
  expect(Number(await playhead.inputValue())).toBeCloseTo(8, 0);
  expect(await seen()).toEqual(["red", "green", "blue"]);
  // The video is there as well, and not at one of the moments before.
  const wanted = Number(await playhead.inputValue());
  const isThere = () =>
    page
      .locator("video.source-video")
      .evaluate(
        (video, wanted) =>
          Math.abs((video as HTMLVideoElement).currentTime - wanted) < 0.05,
        wanted,
      );
  await expect.poll(isThere).toBe(true);
});

test("the picture is that of the playhead, also if it comes late", async ({
  page,
}, testInfo) => {
  await showLate(page);
  await openTalk(page, testInfo, {}, COLORS);
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["red"]);
  const playhead = page.getByLabel("Video playhead");
  const isThere = () =>
    page
      .locator("video.source-video")
      .evaluate((video) => !(video as HTMLVideoElement).seeking);
  for (const [time, color] of [
    [4.5, "green"],
    [1.5, "red"],
    [7.5, "blue"],
  ] as const) {
    await playhead.fill(String(time));
    await expect.poll(isThere).toBe(true);
    await expect.poll(() => colors(page, [0.5, 0.5])).toEqual([color]);
    // Nothing paints it again while it rests, so it has to stay right.
    await page.waitForTimeout(150);
    expect(await colors(page, [0.5, 0.5])).toEqual([color]);
  }
});

test("the picture stays while a clip jumps over what is cut out", async ({
  page,
}, testInfo) => {
  // Everything that is green is gone.
  const cuts = [{ start: 2.5, end: 6.5, kind: "manual" as const }];
  const clip = { id: "a", title: "Red and blue", start: 1, end: 8, cuts };
  await openTalk(page, testInfo, { clips: [clip] }, COLORS);
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["red"]);
  const seen = await watchColors(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => colors(page, [0.5, 0.5])).toEqual(["blue"]);
  expect(await seen()).toEqual(["red", "blue"]);
});
