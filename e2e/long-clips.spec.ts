import { expect, test, type Page } from "@playwright/test";
import { createProject } from "../src/lib/types";
import { openTalk } from "./helpers/talk";
import { fromMenu, newProject, unfold } from "./helpers/menu";
import { clipTitle } from "./helpers/clips";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function openEpisode(page: Page, seconds: number) {
  const project = createProject("My episode", seconds, "talk.mp4", 1280, 720);
  project.cues = [{ id: "hello", start: 0, end: 4, text: "Hello and welcome" }];
  await page.goto("/");
  await newProject(page);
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
  await expect(clipTitle(page)).toHaveText("My episode");

  await button(page, "Export clip").click();
  const dialog = page.getByRole("dialog");
  const resolution = dialog.getByLabel("Resolution");
  const method = dialog.getByLabel("Export method");
  const save = button(page, "Export video");
  await unfold(dialog, "If something looks wrong");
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

test("the command menu makes one clip of everything too", async ({ page }) => {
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

  // What is too long for a video says so before.
  await openEpisode(page, 31 * 60);
  await expect(await search()).toHaveText(/one clip, for its sound/);
});

test("what is too long for a video can still be heard as a whole", async ({
  page,
}) => {
  await openEpisode(page, 3 * 60 * 60);
  await button(page, "Or use all of it as one clip, for its sound").click();
  await expect(page.locator(".toast")).toContainText(
    "A video can only have 30 minutes, but the sound of this clip can be exported as a whole.",
  );
  await expect(page.getByRole("article")).toContainText("00:00 – 3:00:00");

  await button(page, "Export clip").click();
  const dialog = page.getByRole("dialog");
  const sound = button(page, "Only the sound");
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText(/up to 247/)).toBeVisible();
  await button(page, "Video").click();
  await expect(
    dialog.getByText(
      "A video can be up to 30 minutes long at 720p. Shorten this clip.",
    ),
  ).toBeVisible();
  await expect(button(page, "Export video")).toBeDisabled();
  await button(page, "Export only its sound").click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText(/minutes long at/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close dialog" }).click();

  // Nothing else can be made of all clips at once either.
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  await expect(sound).toHaveAttribute("aria-pressed", "true");
});

test("a batch of videos has no place for a whole episode", async ({ page }) => {
  const seconds = 31 * 60;
  const clips = [
    { id: "all", title: "All of it", start: 0, end: seconds },
    { id: "one", title: "A moment", start: 60, end: 70 },
  ];
  const film = { width: 160, height: 90, seconds, rate: 1 };
  await openTalk(page, test.info(), { clips }, film);
  await fromMenu(page, "Several clips or shapes", "More ways to export");
  const dialog = page.getByRole("dialog");
  const start = button(page, "Export selected");
  const tooLong = dialog.getByText(
    "“All of it” is longer than 30 minutes. Shorten it or leave it out.",
  );
  // One of them can be a video, so that is what they begin with.
  await expect(button(page, "Videos")).toHaveAttribute("aria-pressed", "true");
  await expect(tooLong).toBeVisible();
  await expect(start).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /All of it/ }).uncheck();
  await expect(tooLong).toHaveCount(0);
  await expect(start).toBeEnabled();
  await dialog.getByRole("checkbox", { name: /All of it/ }).check();
  await button(page, "Export only the sounds").click();
  await expect(button(page, "Only the sound")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(tooLong).toHaveCount(0);
  await expect(start).toBeEnabled();
});
