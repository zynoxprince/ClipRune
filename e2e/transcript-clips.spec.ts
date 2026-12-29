import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { demoProject } from "../src/lib/demo";
import { newProject } from "./helpers/menu";
import { clipTitle } from "./helpers/clips";

test("transcript range selection crosses pages and search, creates a timed clip, and undoes", async ({
  page,
}) => {
  const project = demoProject();
  project.duration = 200;
  project.cues = Array.from({ length: 120 }, (_, index) => ({
    id: `cue-${index}`,
    start: index,
    end: index + 1,
    text: `Caption number ${index + 1}`,
  }));
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "range.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page
    .getByRole("button", { name: "Start clip at caption 49", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Next caption page", exact: true })
    .click();
  await page.getByLabel("Search transcript").fill("Caption number 119");
  await page
    .getByRole("button", { name: "End clip at caption 119", exact: true })
    .click();
  const selection = page.getByRole("region", {
    name: "Transcript clip selection",
  });
  await expect(selection).toContainText("71 captions");
  await expect(selection).toContainText("01:11 selected");
  await selection
    .getByRole("button", { name: "Create clip", exact: true })
    .click();
  await expect(page.getByLabel("Clip start seconds")).toHaveValue("48");
  await expect(page.getByLabel("Clip end seconds")).toHaveValue("119");
  await expect(clipTitle(page)).toHaveText("Caption number 49");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Clips 3", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByLabel("Search transcript").fill("");
  await page
    .getByRole("button", { name: "Start clip at caption 10", exact: true })
    .click();
  await page
    .getByRole("button", { name: "End clip at caption 2", exact: true })
    .click();
  await expect(selection).toContainText("9.0 s selected");
  expect(
    (
      await new AxeBuilder({ page })
        .exclude("nextjs-portal")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByLabel("Caption 2", { exact: true }).click();
  await page
    .getByRole("button", { name: "Delete caption 2", exact: true })
    .click();
  await expect(
    selection.getByRole("button", { name: "Create clip", exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  // On phones the transcript lives under the Clips tab of the bottom bar.
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips", exact: true })
    .click();
  // It stays in sight, however long the list is.
  await expect(selection).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
