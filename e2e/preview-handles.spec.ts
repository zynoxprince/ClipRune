import AxeBuilder from "@axe-core/playwright";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const tool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true });
const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true });
const captionHandle = (page: Page) => page.getByTitle(/^Captions: drag/);

/** Drag from a point of the picture, both given as shares of its size. */
async function dragPicture(
  page: Page,
  from: { x: number; y: number },
  by: { x: number; y: number },
) {
  const frame = (await page.locator(".preview-canvas").boundingBox())!;
  const x = frame.x + from.x * frame.width;
  const y = frame.y + from.y * frame.height;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by.x * frame.width, y + by.y * frame.height, {
    steps: 5,
  });
}
async function middle(page: Page) {
  const box = (await captionHandle(page).boundingBox())!;
  const frame = (await page.locator(".preview-canvas").boundingBox())!;
  return (box.y + box.height / 2 - frame.y) / frame.height;
}

test("captions can be dragged on the picture, as one step to undo", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByLabel("Video playhead").fill("12");
  await expect(captionHandle(page)).toBeVisible();
  const before = await middle(page);

  // A click on the words opens the tool that styles them.
  await tool(page, "Layout").click();
  await captionHandle(page).click();
  await expect(tool(page, "Captions")).toHaveAttribute("aria-pressed", "true");
  const position = page.getByLabel("Vertical position");
  const saved = await position.inputValue();

  await dragPicture(page, { x: 0.5, y: before }, { x: 0, y: -0.2 });
  // Nothing is saved until the pointer lets go.
  await expect.poll(() => middle(page)).toBeCloseTo(before - 0.2, 1);
  await expect(position).toHaveValue(saved);
  await page.mouse.up();
  await expect(position).toHaveValue(String(Math.round(before * 100 - 20)));
  await undo(page).click();
  await expect(position).toHaveValue(saved);
  await expect(undo(page)).toBeDisabled();

  // Escape, or playback hiding the handle, leaves everything as it was.
  await dragPicture(page, { x: 0.5, y: before }, { x: 0, y: -0.2 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => middle(page)).toBeCloseTo(before, 2);
  await dragPicture(page, { x: 0.5, y: before }, { x: 0, y: -0.2 });
  await page.keyboard.press("k");
  await expect(captionHandle(page)).toHaveCount(0);
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await page.keyboard.press("k");
  await page.getByLabel("Video playhead").fill("12");
  await expect.poll(() => middle(page)).toBeCloseTo(before, 2);
  await expect(undo(page)).toBeDisabled();

  // Anywhere else, the picture is one large play button.
  await page.locator(".preview-canvas").click({
    position: { x: 40, y: 40 },
    force: true,
  });
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
});

test("dragging the picture aims the crop and keeps other clips' focus points", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await tool(page, "Layout").click();
  const focus = page.getByLabel("Horizontal focus");
  await expect(focus).toHaveValue("50");

  // The picture follows the pointer, so dragging left shows more of the right.
  await dragPicture(page, { x: 0.5, y: 0.4 }, { x: -0.3, y: 0 });
  await page.mouse.up();
  const aimed = Number(await focus.inputValue());
  expect(aimed).toBeGreaterThan(55);
  await undo(page).click();
  await expect(focus).toHaveValue("50");

  // One clip follows focus points of its own.
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page.getByRole("button", { name: "Add focus point" }).click();
  const points = page
    .getByRole("list", { name: "Focus points" })
    .getByRole("listitem");
  await expect(points).toHaveCount(1);
  await page.getByLabel("Video playhead").fill("2");
  await dragPicture(page, { x: 0.5, y: 0.4 }, { x: -0.3, y: 0 });
  await page.mouse.up();
  await expect(points).toHaveCount(2);

  // Aiming another clip, or all of them, leaves those points alone.
  await page.getByRole("button", { name: "Clips 1", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByRole("button", { name: "All clips", exact: true }).click();
  await expect(points).toHaveCount(0);
  await dragPicture(page, { x: 0.5, y: 0.4 }, { x: 0.3, y: 0 });
  await page.mouse.up();
  expect(Number(await focus.inputValue())).toBeLessThan(45);
  await page.getByRole("button", { name: /CLIP 01/ }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await expect(points).toHaveCount(2);

  // Zooming in frees the other direction.
  await page.getByRole("button", { name: /CLIP 02/ }).click();
  const zoom = page.getByLabel("Zoom", { exact: true });
  await expect(zoom).toHaveValue("100");
  const frame = (await page.locator(".preview-canvas").boundingBox())!;
  await page.mouse.move(frame.x + 60, frame.y + 60);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -50);
  await page.keyboard.up("Control");
  await expect(zoom).toHaveValue("165");
  await expect(page.getByLabel("Vertical focus")).toBeVisible();
});

test("safe zones show what apps cover and stay out of the way", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  const zones = page.getByRole("button", { name: "Safe zones" });
  await zones.click();
  await expect(zones).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Apps cover the shaded area")).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include(".editor")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  // They describe vertical video only.
  await tool(page, "Layout").click();
  await page.getByRole("button", { name: "16:9 YouTube" }).click();
  await expect(zones).toHaveCount(0);
  await expect(page.getByText("Apps cover the shaded area")).toHaveCount(0);
});
