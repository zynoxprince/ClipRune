import { expect, test, type Page } from "@playwright/test";
import { createProject } from "../src/lib/types";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function openEpisode(page: Page, seconds: number) {
  const project = createProject("My episode", seconds, "talk.mp4", 1280, 720);
  project.cues = [{ id: "hello", start: 0, end: 4, text: "Hello and welcome" }];
  await page.goto("/");
  await button(page, "Import a video").click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "project.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue("My episode");
  await button(page, "Clips 0").click();
}

test("a whole episode becomes one clip, and says how it can be exported", async ({
  page,
}) => {
  await openEpisode(page, 25 * 60);
  await button(page, "Or use all of it as one clip").click();
  const card = page.getByRole("article");
  await expect(card).toContainText("My episode");
  await expect(card).toContainText("00:00 – 25:00");
  await expect(page.getByLabel("Clip title")).toHaveValue("My episode");

  await button(page, "Export clip").click();
  const dialog = page.getByRole("dialog");
  const resolution = dialog.getByLabel("Resolution");
  const method = dialog.getByLabel("Export method");
  const save = button(page, "Export video");
  await resolution.selectOption("1080");
  await expect(
    dialog.getByText(
      "A video can be up to 20 minutes long at 1080p. Choose 720p or shorten this clip.",
    ),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await method.selectOption("capture");
  await expect(
    dialog.getByText(
      "A recording can be up to 5 minutes long at 1080p. Shorten this clip.",
    ),
  ).toBeVisible();
  await resolution.selectOption("720");
  await expect(
    dialog.getByText(
      "A recording can be up to 10 minutes long at 720p. Choose the automatic method or shorten this clip.",
    ),
  ).toBeVisible();
  await method.selectOption("auto");
  await expect(dialog.getByText(/minutes long at/)).toHaveCount(0);
});

test("the command menu makes one clip of everything too, unless it is too long", async ({
  page,
}) => {
  await openEpisode(page, 12 * 60);
  const search = async () => {
    await page.keyboard.press("Control+k");
    await page
      .getByLabel("Search commands, clips and captions")
      .fill("whole episode");
    return page.getByRole("option", { name: /entire video/ });
  };
  await (await search()).click();
  await expect(page.getByRole("article")).toContainText("00:00 – 12:00");

  await openEpisode(page, 31 * 60);
  await expect(button(page, "Or use all of it as one clip")).toHaveCount(0);
  await expect(await search()).toHaveCount(0);
});
