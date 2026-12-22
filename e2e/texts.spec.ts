import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createProject, type Clip, type Project } from "../src/lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const toast = (page: Page) => page.locator(".toast");
const list = (page: Page) =>
  page.getByRole("list", { name: "Text in this clip" });
const entry = (page: Page, name: string | RegExp) =>
  list(page).getByRole("button", { name });
const words = (page: Page) => page.getByLabel("Text on the picture");
/** The same texts on the timeline, and on the picture. */
const block = (page: Page, name: string) =>
  page.getByTitle(`${name}: drag to move, click to change`, { exact: true });
const onPicture = (page: Page) => block(page, "Text");
const slider = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });

/** Ten dark seconds, so that everything bright is a text. */
const darkVideo = () => {
  const file = test.info().outputPath("dark.mp4");
  execFileSync("ffmpeg", [
    ...["-v", "error", "-f", "lavfi", "-i", "color=0x203040:s=640x360:r=30"],
    ...["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000"],
    ...["-t", "10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"],
    file,
  ]);
  return file;
};
async function open(page: Page, clips: Clip[], changes: Partial<Project> = {}) {
  const project: Project = {
    ...createProject("Words", 10, "dark.mp4", 640, 360),
    captionStyle: "none",
    clips,
    ...changes,
  };
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("Words");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(darkVideo());
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /CLIP 01/ }).click();
}
const clip = (id: string, start: number, end: number): Clip => ({
  id,
  title: `Clip ${id}`,
  start,
  end,
});

async function drag(page: Page, from: [number, number], by: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] + by[0] / 2, from[1] + by[1] / 2);
  await page.mouse.move(from[0] + by[0], from[1] + by[1]);
  await page.mouse.up();
}
/** Its middle and size, as shares of the frame. */
async function placeOf(page: Page) {
  const frame = (await page.locator(".preview-canvas").boundingBox())!;
  const box = (await onPicture(page).boundingBox())!;
  return {
    x: (box.x + box.width / 2 - frame.x) / frame.width,
    y: (box.y + box.height / 2 - frame.y) / frame.height,
    middle: [box.x + box.width / 2, box.y + box.height / 2] as [number, number],
    frame,
    box,
  };
}
/** Where the bright parts of a picture are, as shares of it, if there are any. */
function bright(pixels: ArrayLike<number>, width: number, height: number) {
  let [left, right, top, bottom, count] = [width, 0, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 3] < 190) continue;
      count++;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  return count
    ? {
        left: left / width,
        right: right / width,
        top: top / height,
        bottom: bottom / height,
      }
    : null;
}
const SIZE = [180, 320] as const;
const inPreview = async (page: Page) =>
  bright(
    await page.locator(".preview-canvas").evaluate(
      (canvas: HTMLCanvasElement, [width, height]) => {
        const small = document.createElement("canvas");
        Object.assign(small, { width, height });
        const context = small.getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(canvas, 0, 0, width, height);
        const { data } = context.getImageData(0, 0, width, height);
        return Array.from(data).filter((_, index) => index % 4 !== 3);
      },
      [...SIZE],
    ),
    ...SIZE,
  );
const inFile = (file: string, time: number) =>
  bright(
    execFileSync("ffmpeg", [
      ...["-v", "error", "-ss", String(time), "-i", file, "-frames:v", "1"],
      ...["-vf", `scale=${SIZE.join(":")}:flags=area,format=rgb24`],
      ...["-f", "rawvideo", "pipe:1"],
    ]),
    ...SIZE,
  );

test("text is one key away, and undo, delete and looks work on it", async ({
  page,
}) => {
  await open(page, [clip("one", 0, 8)]);
  await page.getByLabel("Video playhead").fill("2");
  await page.keyboard.press("t");
  // What it says is replaced by the first key, which was not the one before.
  await expect(words(page)).toBeFocused();
  await expect(words(page)).toHaveValue("Your text");
  await page.keyboard.type("Wait for it");
  await expect(words(page)).toHaveValue("Wait for it");
  await expect(entry(page, "Wait for it")).toContainText("00:02.0 · 3.0 s");
  await expect(block(page, "Wait for it")).toBeVisible();
  await expect(onPicture(page)).toHaveCount(1);
  const small = (await inPreview(page))!;
  expect((small.left + small.right) / 2).toBeCloseTo(0.5, 1);

  // One undo for the words, and one for the text.
  await button(page, "Undo").click();
  await expect(entry(page, "Your text")).toBeVisible();
  await button(page, "Undo").click();
  await expect(onPicture(page)).toHaveCount(0);
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await button(page, "Redo").click();
  await button(page, "Redo").click();
  await expect(entry(page, "Wait for it")).toBeVisible();

  // A look decides more than one thing, and the next text has it as well.
  const looks = page.getByRole("group", { name: "Look" });
  await expect(looks.getByRole("button", { name: "Note" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await looks.getByRole("button", { name: "Highlight" }).click();
  await expect(button(page, "The accent color")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByLabel("Video playhead").fill("6");
  await button(page, "Add text").click();
  await expect(words(page)).toBeFocused();
  await expect(
    looks.getByRole("button", { name: "Highlight" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(entry(page, "Your text")).toContainText("00:06.0 · 2.0 s");

  // Delete is for what is open, not for the whole clip.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("Removed the text.");
  await expect(entry(page, "Your text")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /CLIP 01/ })).toBeVisible();
  await toast(page).getByRole("button", { name: "Bring it back" }).click();
  await expect(entry(page, "Your text")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(toast(page)).toContainText("Clip deleted.");
  await page.keyboard.press("t");
  await expect(toast(page)).toContainText(
    "Select a clip first, then add text to it.",
  );
});

test("a text goes where it is dragged, on the picture and on the timeline", async ({
  page,
}) => {
  await open(page, [clip("one", 1, 9)]);
  await openTool(page, "Text");
  await button(page, "Add text").click();
  await words(page).fill("Look");
  const at = await placeOf(page);
  expect(at.x).toBeCloseTo(0.5, 2);

  // Freely in both directions, and back with one undo.
  await drag(page, at.middle, [-at.frame.width * 0.2, at.frame.height * 0.33]);
  const moved = await placeOf(page);
  expect(moved.x).toBeCloseTo(at.x - 0.2, 1);
  expect(moved.y).toBeCloseTo(at.y + 0.33, 1);
  const seen = (await inPreview(page))!;
  expect((seen.left + seen.right) / 2).toBeCloseTo(moved.x, 1);
  expect((seen.top + seen.bottom) / 2).toBeCloseTo(moved.y, 1);
  // Near the middle it lands exactly there.
  await drag(page, moved.middle, [
    at.middle[0] - moved.middle[0] + 2,
    at.frame.y + at.frame.height / 2 - moved.middle[1] + 2,
  ]);
  await page.getByText("Font, place and motion").click();
  await expect(slider(page, "Left–right")).toHaveValue("50");
  await expect(slider(page, "Up–down")).toHaveValue("50");
  await button(page, "Undo").click();
  await expect(slider(page, "Left–right")).not.toHaveValue("50");
  expect((await placeOf(page)).x).toBeCloseTo(moved.x, 2);

  // One corner changes its size, another one turns it.
  const before = await slider(page, "Size").inputValue();
  const { box, middle } = await placeOf(page);
  const corner = page.getByTitle("Drag to change the size");
  const grip = (await corner.boundingBox())!;
  const from = [grip.x + grip.width / 2, grip.y + grip.height / 2] as const;
  await drag(page, [...from], [from[0] - middle[0], from[1] - middle[1]]);
  expect(Number(await slider(page, "Size").inputValue())).toBeCloseTo(
    Number(before) * 2,
    0,
  );
  expect((await placeOf(page)).box.width).toBeGreaterThan(box.width * 1.5);
  const turn = (await page.getByTitle("Drag to turn").boundingBox())!;
  const start = [turn.x + turn.width / 2, turn.y + turn.height / 2] as const;
  const center = (await placeOf(page)).middle;
  // A quarter of a turn, from the upper right to the lower right.
  await drag(
    page,
    [...start],
    [
      -(start[1] - center[1]) - (start[0] - center[0]),
      start[0] - center[0] - (start[1] - center[1]),
    ],
  );
  await expect(slider(page, "Tilt")).toHaveValue("90");
  const turned = await placeOf(page);
  expect(turned.box.height).toBeGreaterThan(turned.box.width);

  // On the timeline it starts later, stays longer, and never leaves its clip.
  await button(page, "Fit clip").click();
  const look = block(page, "Look");
  const line = (await page
    .getByRole("region", { name: "Timeline" })
    .getByLabel("Video playhead")
    .boundingBox())!;
  const own = (await look.boundingBox())!;
  const second = own.width / 3;
  expect(own.x).toBeGreaterThan(line.x);
  await drag(
    page,
    [own.x + own.width / 2, own.y + own.height / 2],
    [second * 2, 0],
  );
  await expect(entry(page, "Look")).toContainText("00:02.0 · 3.0 s");
  const later = (await look.boundingBox())!;
  await drag(
    page,
    [later.x + later.width - 4, later.y + later.height / 2],
    [second * 1.5, 0],
  );
  await expect(entry(page, "Look")).toContainText("00:02.0 · 4.5 s");
  const longer = (await look.boundingBox())!;
  await drag(
    page,
    [longer.x + longer.width / 2, longer.y + longer.height / 2],
    [second * 9, 0],
  );
  await expect(entry(page, "Look")).toContainText("00:03.5 · 4.5 s");
  // It ends with the clip now, so it goes along with its end.
  await page.getByLabel("Clip end seconds").fill("8");
  await expect(entry(page, "Look")).toContainText("00:02.5 · 4.5 s");
});

test("one text can be on every clip, or in all of one", async ({ page }) => {
  await open(page, [clip("one", 0, 5), clip("two", 5, 10)]);
  await openTool(page, "Text");
  await button(page, "Add text").click();
  await words(page).fill("@tester");
  await page.getByLabel("Show it in the whole clip").check();
  await expect(entry(page, "@tester")).toContainText("Whole clip");
  await expect(slider(page, "Stays for")).toHaveCount(0);
  await button(page, "Add it to every clip").click();
  await expect(toast(page)).toContainText("One more clip has this text now.");
  await button(page, "Add it to every clip").click();
  await expect(toast(page)).toContainText("Every other clip has this text");

  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(entry(page, "@tester")).toContainText("Whole clip");
  await expect(onPicture(page)).toHaveCount(1);
  // The title has a place of its own, and is open when no text is.
  await expect(
    page.getByLabel("On-screen title", { exact: true }),
  ).toBeVisible();
  await block(page, "@tester").click();
  await expect(words(page)).toHaveValue("@tester");
  await page.getByLabel("Show it in the whole clip").uncheck();
  await expect(entry(page, "@tester")).toContainText("00:00.0 · 3.0 s");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await expect(entry(page, "@tester")).toContainText("Whole clip");
});

test("a text is in the file where and when the preview shows it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, [clip("one", 1, 6)]);
  await page.getByLabel("Video playhead").fill("3");
  await openTool(page, "Text");
  await button(page, "Add text").click();
  await words(page).fill("Read this\nnow");
  await slider(page, "Stays for").fill("1.5");
  await page.getByText("Font, place and motion").click();
  await slider(page, "Up–down").fill("70");
  await slider(page, "Left–right").fill("38");
  await button(page, "Anton").click();
  await page.getByLabel("Video playhead").fill("3.8");
  await expect.poll(() => inPreview(page)).not.toBeNull();
  // The font is there before anything is compared.
  await page.waitForTimeout(500);
  const preview = (await inPreview(page))!;
  expect((preview.left + preview.right) / 2).toBeCloseTo(0.38, 1);

  await button(page, "Export clip").click();
  await page.getByLabel("Video format").selectOption("mp4");
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await button(page, "Export video").click();
  const file = (await (await download).path())!;
  for (const time of [0.5, 1.9, 3.55, 4.5])
    expect(inFile(file, time), `${time}`).toBeNull();
  for (const time of [2.4, 2.8, 3.2]) {
    const exported = inFile(file, time);
    expect(exported, `${time}`).not.toBeNull();
    for (const edge of ["left", "right", "top", "bottom"] as const)
      expect(
        Math.abs(exported![edge] - preview[edge]),
        `${edge} at ${time}`,
      ).toBeLessThan(0.012);
  }
});

for (const [device, viewport] of [
  ["a laptop", { width: 1280, height: 720 }],
  ["a phone", { width: 390, height: 844 }],
] as const)
  test(`the tools for text fit ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore a sample" }).click();
    if (viewport.width < 760) await button(page, "Style").click();
    const tools = page.getByRole("group", { name: "Clip tools" });
    if (viewport.width > 760)
      expect(
        await tools.evaluate((rail) => rail.scrollHeight - rail.clientHeight),
      ).toBeLessThanOrEqual(0);
    await openTool(page, "Text");
    const check = async () => {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        // Colors that are still changing cannot be judged.
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length))
          .toBe(0);
        const { violations } = await new AxeBuilder({ page })
          .include(".editor")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(violations).toEqual([]);
      }
    };
    await page.getByLabel("On-screen title", { exact: true }).fill("Read me");
    await expect(page.getByLabel("Title size")).toBeVisible();
    await check();
    await button(page, "Add 🔥").click();
    await expect(entry(page, /🔥/)).toHaveAttribute("aria-expanded", "true");
    await expect(words(page)).not.toBeFocused();
    await button(page, "Add text").click();
    await expect(words(page)).toBeInViewport();
    await page.getByText("Font, place and motion").click();
    await check();
    // Open from here on, but out of the way of other tools.
    await openTool(page, "Captions");
    await onPicture(page).last().click();
    await expect(words(page)).toHaveValue("Your text");
    await expect(words(page)).toBeInViewport();
  });
