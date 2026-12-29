import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The sample is 72 seconds long; its first clip runs from 11 to 35. */
async function openSample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(clipEnd(page)).toHaveValue("35");
}
const clipStart = (page: Page) => page.getByLabel("Clip start seconds");
const clipEnd = (page: Page) => page.getByLabel("Clip end seconds");
const playhead = (page: Page) => page.getByLabel("Video playhead");
const undo = (page: Page) =>
  page.getByRole("button", { name: "Undo", exact: true });
const clipsTab = (page: Page, count: number) =>
  page.getByRole("button", { name: `Clips ${count}`, exact: true });

/** Drag from the middle of an element to a moment on the whole timeline. */
async function dragTo(page: Page, name: string, seconds: number) {
  const handle = await page.getByRole("slider", { name }).boundingBox();
  const track = await playhead(page).boundingBox();
  if (!handle || !track) throw new Error("The timeline is not visible.");
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  const x = track.x + (seconds / 72) * track.width;
  await page.mouse.move(x - 40, y, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
}

test("dragging a clip edge snaps to speech and is one step to undo", async ({
  page,
}) => {
  await openSample(page);
  // Captions meet at 29 seconds, so letting go nearby lands exactly there.
  await dragTo(page, "Trim clip end", 29.25);
  await expect(clipEnd(page)).toHaveValue("29");
  await page.mouse.up();
  await expect(clipEnd(page)).toHaveValue("29");
  await undo(page).click();
  await expect(clipEnd(page)).toHaveValue("35");
  await expect(undo(page)).toBeDisabled();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(clipEnd(page)).toHaveValue("29");

  await dragTo(page, "Trim clip start", 20);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(clipStart(page)).toHaveValue("11");

  // The same edge is within reach of the keyboard.
  await page.getByRole("slider", { name: "Trim clip start" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(clipStart(page)).toHaveValue("11.1");
});

test("clips can be cut, copied and removed from the keyboard", async ({
  page,
}) => {
  await openSample(page);
  await playhead(page).fill("20");
  await page.keyboard.press("s");
  await expect(clipsTab(page, 4)).toBeVisible();
  await expect(clipStart(page)).toHaveValue("20");
  await page.keyboard.press("[");
  await expect(clipEnd(page)).toHaveValue("20");
  await page.keyboard.press("d");
  await expect(clipsTab(page, 5)).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(clipsTab(page, 4)).toBeVisible();
  await page.getByRole("button", { name: "Bring it back" }).click();
  await expect(clipsTab(page, 5)).toBeVisible();
  // It comes back selected: the copy that ran from 11 to 20.
  await expect(clipEnd(page)).toHaveValue("20");
  await expect(playhead(page)).toHaveValue("11");

  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("i");
  await expect(clipStart(page)).toHaveValue("16");

  // Letters typed into a field are text, not commands.
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  const title = page.getByLabel("Clip title", { exact: true });
  await title.fill("");
  await title.pressSequentially("sdn");
  await expect(title).toHaveValue("sdn");
  await expect(clipsTab(page, 5)).toBeVisible();
});

test("a burst of typing is undone at once", async ({ page }) => {
  await openSample(page);
  const name = page.getByLabel("Project name", { exact: true });
  await name.press("End");
  await name.pressSequentially(" for good");
  await expect(name).toHaveValue(
    "A different kind of creative workflow for good",
  );
  await undo(page).click();
  await expect(name).toHaveValue("A different kind of creative workflow");
  await expect(undo(page)).toBeDisabled();
});

test("the timeline zooms to the clip and back", async ({ page }) => {
  await openSample(page);
  const ruler = page.getByRole("region", { name: "Timeline" });
  await page.getByRole("button", { name: "Fit clip" }).click();
  await expect(page.getByRole("button", { name: "Whole video" })).toBeVisible();
  // Captions far outside of the clip are not part of the picture any more.
  await expect(ruler.getByText("The best ideas rarely arrive")).toHaveCount(0);
  await page.getByRole("button", { name: "Zoom timeline in" }).click();
  await page.getByRole("button", { name: "Whole video" }).click();
  await expect(ruler.getByText("The best ideas rarely arrive")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Zoom timeline out" }),
  ).toBeDisabled();
  const track = (await playhead(page).boundingBox())!;
  await page.mouse.move(track.x + track.width / 2, track.y + 20);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await expect(page.getByRole("button", { name: "Whole video" })).toBeVisible();
});

test("every command and caption can be found from the keyboard", async ({
  page,
}) => {
  await openSample(page);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog").getByRole("combobox");
  await expect(search).toBeFocused();
  const accessibility = await new AxeBuilder({ page })
    .include("dialog")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await search.fill("square");
  await page.keyboard.press("Enter");
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "1 / 1",
  );
  await page.keyboard.press("Control+k");
  await search.fill("thousand followers");
  await page.keyboard.press("Enter");
  await expect(playhead(page)).toHaveValue("29");
  await page.keyboard.press("?");
  await expect(
    page.getByRole("dialog", { name: "Keyboard shortcuts" }),
  ).toBeVisible();
});

test("playback follows the keyboard and keeps to the clip", async ({
  page,
}) => {
  await openSample(page);
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => Number(await playhead(page).inputValue()))
    .toBeGreaterThan(11.4);
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("End");
  await expect(playhead(page)).toHaveValue("35");
  await page.keyboard.press("Home");
  await expect(playhead(page)).toHaveValue("11");
  await page.getByLabel("Playback speed").selectOption("2");
  await page.keyboard.press("Space");
  const from = Date.now();
  await expect
    .poll(async () => Number(await playhead(page).inputValue()))
    .toBeGreaterThan(14);
  // Three seconds of video at double speed take about half of that.
  expect(Date.now() - from).toBeLessThan(2900);
});
