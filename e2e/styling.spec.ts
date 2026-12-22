import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect, type Page } from "@playwright/test";

const source = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

/** RGB of the preview, scaled down to the size compared with exported frames. */
const previewPixels = (page: Page, width: number, height: number) =>
  page.locator(".preview-canvas").evaluate(
    (canvas, size) => {
      const small = document.createElement("canvas");
      small.width = size.width;
      small.height = size.height;
      const context = small.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        canvas as HTMLCanvasElement,
        0,
        0,
        size.width,
        size.height,
      );
      const { data } = context.getImageData(0, 0, size.width, size.height);
      return Array.from(data).filter((_, index) => index % 4 !== 3);
    },
    { width, height },
  );
const framePixels = (file: string, time: number, w: number, h: number) =>
  Array.from(
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-ss",
      String(time),
      "-i",
      file,
      "-frames:v",
      "1",
      "-vf",
      `scale=${w}:${h}:flags=area,format=rgb24`,
      "-f",
      "rawvideo",
      "pipe:1",
    ]),
  );
const difference = (a: number[], b: number[]) =>
  a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) /
  a.length;

async function importVideo(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(source);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
}
const tool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true });

test("a template changes the whole look in one step, and undo brings it back", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await tool(page, "Templates").click();
  const classic = page.getByRole("button", { name: "Classic", exact: true });
  const neon = page.getByRole("button", { name: "Neon", exact: true });
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  await neon.click();
  await expect(neon).toHaveAttribute("aria-pressed", "true");
  await tool(page, "Captions").click();
  await expect(
    page.getByRole("button", { name: "After dark Neon glow" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "MAKE IT HAPPEN Spotlight" }),
  ).toHaveAttribute("aria-pressed", "true");
  await tool(page, "Templates").click();
  await expect(classic).toHaveAttribute("aria-pressed", "true");

  // One clip can go its own way, and then lead the others.
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await neon.click();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(classic).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await page
    .getByRole("button", { name: "Copy its style to all clips" })
    .click();
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  await expect(neon).toHaveAttribute("aria-pressed", "true");
});

test("caption styles are shown with the color and font in use", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await tool(page, "Captions").click();
  const picture = (name: string) =>
    page.getByRole("img", { name, exact: true }).evaluate((element) => {
      const canvas = element as HTMLCanvasElement;
      const { data } = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height);
      let pink = 0;
      let left = canvas.width;
      let right = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 200) continue;
        const x = (i / 4) % canvas.width;
        left = Math.min(left, x);
        right = Math.max(right, x);
        const near = [0xf9, 0xa8, 0xd4].every(
          (value, channel) => Math.abs(value - data[i + channel]) < 6,
        );
        if (near) pink++;
      }
      return { pink, width: right - left };
    });
  const before = await picture("Follow along");
  expect(before.pink).toBe(0);
  expect(before.width).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Use #f9a8d4 accent" }).click();
  await expect
    .poll(async () => (await picture("Follow along")).pink)
    .toBeGreaterThan(500);
  // This style keeps its white text.
  expect((await picture("Keep it simple.")).pink).toBe(0);

  await page.getByText("Font, animation and more").click();
  await page.getByRole("button", { name: "Bebas Neue", exact: true }).click();
  // A narrow typeface.
  await expect
    .poll(async () => (await picture("Follow along")).width)
    .toBeLessThan(before.width * 0.95);
});

test("the exported file matches the preview with color, title, movement and progress", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await importVideo(page);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds").fill("2");
  await tool(page, "Layout").click();
  await page.getByLabel("Zoom", { exact: true }).fill("150");
  // A part of the test pattern with strong colors, so losing them shows.
  await page.getByLabel("Horizontal focus", { exact: true }).fill("0");
  await tool(page, "Effects").click();
  await page.getByRole("button", { name: "Mono", exact: true }).click();
  await page.getByRole("button", { name: "Slow push", exact: true }).click();
  await page
    .getByRole("group", { name: "Progress bar" })
    .getByRole("button", { name: "Bottom" })
    .click();
  await page.getByLabel("Your name or @handle").fill("@tester");
  await page.getByLabel("Handle position").selectOption("bottom-right");
  await tool(page, "Text").click();
  await page.getByLabel("On-screen title", { exact: true }).fill("Look here");
  await page.getByRole("button", { name: "Accent", exact: true }).click();

  await page.getByLabel("Video playhead").fill("1.5");
  const size = [90, 160] as const;
  // Wait for the seeked picture: the bar covers three quarters of the width.
  await expect
    .poll(async () => {
      const pixels = await previewPixels(page, ...size);
      const at = (x: number) => (159 * size[0] + x) * 3;
      return [pixels[at(60) + 1] > 200, pixels[at(80) + 1] < 120];
    })
    .toEqual([true, true]);
  await page.waitForTimeout(300);
  const preview = await previewPixels(page, ...size);

  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption("mp4");
  const pending = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const file = (await (await pending).path())!;
  const exported = framePixels(file, 1.5, ...size);
  await testInfo.attach("exported-frame", {
    body: execFileSync("ffmpeg", [
      "-v",
      "error",
      "-ss",
      "1.5",
      "-i",
      file,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "pipe:1",
    ]),
    contentType: "image/png",
  });
  expect(difference(preview, exported)).toBeLessThan(9);

  // The picture is black and white, but the accent title is still lime.
  const rgb = (x: number, y: number) =>
    exported.slice((y * size[0] + x) * 3, (y * size[0] + x) * 3 + 3);
  const [r, g, b] = rgb(45, 90);
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(14);
  // Just inside the title's box, left of its first letter.
  const title = rgb(31, 25);
  expect(title[1] - title[2]).toBeGreaterThan(60);
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,width,height",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(Number(probe.format.duration)).toBeCloseTo(2, 0);
  expect(probe.streams).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ codec_name: "h264", width: 720, height: 1280 }),
      expect.objectContaining({ codec_name: "aac" }),
    ]),
  );
});

test("split screen shows two parts of the video and can swap them", async ({
  page,
}) => {
  await importVideo(page);
  await tool(page, "Captions").click();
  await page.getByRole("button", { name: "Just the moment" }).click();
  await tool(page, "Layout").click();
  const halves = async () => {
    const pixels = await previewPixels(page, 45, 80);
    return [pixels.slice(0, 45 * 40 * 3), pixels.slice(45 * 40 * 3)];
  };
  await page.getByRole("button", { name: "Split screen", exact: true }).click();
  await expect
    .poll(async () => {
      const [top, bottom] = await halves();
      return difference(top, bottom) > 15;
    })
    .toBe(true);
  const [top, bottom] = await halves();
  await page.getByRole("button", { name: /swap/i }).click();
  await expect
    .poll(async () => {
      const [nextTop, nextBottom] = await halves();
      return Math.max(difference(nextTop, bottom), difference(nextBottom, top));
    })
    .toBeLessThan(2);
});

test("looks match in browsers without canvas filters", async ({
  page,
  context,
}) => {
  await importVideo(page);
  await tool(page, "Effects").click();
  await page.getByRole("button", { name: "Golden", exact: true }).click();
  await page.getByLabel("Contrast", { exact: true }).fill("120");
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await page.waitForTimeout(300);
  const native = await previewPixels(page, 45, 80);
  const other = await context.newPage();
  // What Safari looks like to the renderer.
  await other.addInitScript(() => {
    delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter;
  });
  await other.goto(page.url());
  await expect(other.getByLabel("Project name")).toHaveValue("test-video");
  expect(
    await other.evaluate(() => "filter" in CanvasRenderingContext2D.prototype),
  ).toBe(false);
  await expect
    .poll(async () => difference(native, await previewPixels(other, 45, 80)))
    .toBeLessThan(3);
});
