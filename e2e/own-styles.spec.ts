import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, showColors } from "./helpers/accessible";
import { newProject } from "./helpers/menu";

const VIDEO = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const openTool = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name, exact: true })
    .click();
const own = (page: Page) => page.getByRole("group", { name: "Your styles" });
const starting = (page: Page) => page.getByLabel("New projects start with");
const toast = (page: Page) => page.locator(".toast");
const nameField = (page: Page) => page.getByLabel("Name of the style");

async function importVideo(page: Page) {
  await button(page, "Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(VIDEO);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
}
/** Gives the project a look that no template has, with a name on it. */
async function makeOwnLook(page: Page) {
  await openTool(page, "Layout");
  await button(page, "1:1 Square").click();
  await openTool(page, "Effects");
  await page.getByLabel("Your name or @handle").fill("@evening");
  await openTool(page, "Captions");
  await button(page, "After dark Neon glow").click();
}
async function saveStyle(page: Page, name: string) {
  await openTool(page, "Templates");
  await button(page, "Save this style").click();
  await nameField(page).fill(name);
  await button(page, "Save style").click();
}

test("new projects start with a style that was saved, in its shape", async ({
  page,
}) => {
  await page.goto("/");
  await newProject(page);
  // There is nothing to choose for whoever starts out.
  await expect(starting(page)).toHaveCount(0);
  await page.getByLabel("Upload video").setInputFiles(VIDEO);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await makeOwnLook(page);
  await saveStyle(page, "Evening show");
  await expect(toast(page)).toContainText(
    "“Evening show” is saved, and new projects start with it.",
  );
  await expect(own(page).getByRole("button", { pressed: true })).toHaveText(
    "Evening show",
  );
  await expect(starting(page).locator("option:checked")).toHaveText(
    "Evening show",
  );

  await page.goto("/");
  await importVideo(page);
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "1 / 1",
  );
  await openTool(page, "Effects");
  await expect(page.getByLabel("Your name or @handle")).toHaveValue("@evening");
  await openTool(page, "Captions");
  await expect(button(page, "After dark Neon glow")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Nobody has to take a step back to get rid of anything.
  await expect(button(page, "Undo")).toBeDisabled();

  // This one is for another channel.
  await page.goto("/");
  await newProject(page);
  await expect(starting(page).locator("option:checked")).toHaveText(
    "Evening show",
  );
  await starting(page).selectOption("podcast");
  await page.getByLabel("Upload video").setInputFiles(VIDEO);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await expect(page.locator(".preview-canvas")).toHaveCSS(
    "aspect-ratio",
    "9 / 16",
  );
  await openTool(page, "Templates");
  await expect(button(page, "Podcast")).toHaveAttribute("aria-pressed", "true");
});

test("a style of one's own can be renamed, brought up to date and deleted", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await openTool(page, "Captions");
  await button(page, "Keep it simple. Clean").click();
  await page
    .getByRole("button", { name: "Save this style for other videos" })
    .click();
  await expect(nameField(page)).toBeFocused();
  await expect(button(page, "Save style")).toBeDisabled();
  await nameField(page).press("Escape");
  await expect(nameField(page)).toHaveCount(0);
  await button(page, "Save this style").click();
  await nameField(page).fill("  Calm  ");
  await page.getByLabel("Start new projects with it").uncheck();
  await nameField(page).press("Enter");
  await expect(toast(page)).toContainText("“Calm” is saved on this device.");
  await expect(starting(page)).toHaveValue("classic");

  const calm = own(page).getByRole("button", { name: "Calm", exact: true });
  await expect(calm).toHaveAttribute("aria-pressed", "true");
  await button(page, "Neon").click();
  await expect(calm).toHaveAttribute("aria-pressed", "false");
  await button(page, "Change the style Calm").click();
  await nameField(page).fill("Night");
  await button(page, "Update it to the current look").click();
  await expect(toast(page)).toContainText("“Night” looks like this");
  await expect(button(page, "Update it to the current look")).toBeDisabled();
  // Something that the style has not had so far.
  await openTool(page, "Effects");
  await page.getByLabel("Your name or @handle").fill("@night");
  await openTool(page, "Templates");
  await expect(own(page).getByRole("button", { pressed: true })).toHaveText(
    "Night",
  );
  await button(page, "Change the style Night").click();
  await button(page, "Update it to the current look").click();
  await expect(button(page, "Update it to the current look")).toBeDisabled();

  // It is there in the next session, too, and wherever styles are offered.
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await openTool(page, "Templates");
  const night = own(page).getByRole("button", { name: "Night", exact: true });
  await expect(night).toHaveAttribute("aria-pressed", "true");
  await button(page, "Classic").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("night");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Night applied.");
  await expect(night).toHaveAttribute("aria-pressed", "true");
  await button(page, "Undo").click();
  await expect(button(page, "Classic")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Find clips" }).first().click();
  await expect(
    page.getByLabel("Give them a look").locator("optgroup").first(),
  ).toHaveAttribute("label", "Your styles");
  await button(page, "Close dialog").click();

  // A question that was left open does not wait in the next project.
  await button(page, "Save this style").click();
  await expect(nameField(page)).toBeVisible();
  await button(page, "Back to projects").click();
  await page.locator(".project-card").first().click();
  await openTool(page, "Templates");
  await expect(button(page, "Classic")).toHaveAttribute("aria-pressed", "true");
  await expect(nameField(page)).toHaveCount(0);

  await starting(page).selectOption({ label: "Night" });
  await button(page, "Change the style Night").click();
  await button(page, "Delete this style").click();
  await expect(toast(page)).toContainText(
    "Deleted “Night”. Your clips stay as they are.",
  );
  await expect(night).toHaveCount(0);
  await expect(starting(page)).toHaveValue("classic");
  await page.reload();
  await openTool(page, "Templates");
  await expect(button(page, "Save this style")).toBeVisible();
  await expect(night).toHaveCount(0);
});

for (const { name, width, height } of [
  { name: "a desk", width: 1280, height: 720 },
  { name: "a phone", width: 390, height: 844 },
])
  test(`styles of one's own are readable on ${name} in both themes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await button(page, "Explore a sample").click();
    if (width < 760) await button(page, "Style").click();
    await saveStyle(page, "A style with quite a long name for its card");
    await button(
      page,
      "Change the style A style with quite a long name for its card",
    ).click();
    for (const theme of ["light", "dark"] as const) {
      await showColors(page, theme);
      await expectAccessible(page, ".editor");
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await button(page, "Save this style").click();
    await expect(nameField(page)).toBeFocused();
    await expectAccessible(page, ".editor");
  });
