import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs/promises";
const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
test("storage management backs up edits, removes only video, and reattaches source", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video").setInputFiles(fixture);
  await page.getByLabel("Project name").fill("Keep these edits");
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip title", { exact: true }).fill("A retained clip");
  await page
    .getByRole("button", { name: "Device storage", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Keep these edits", exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Back up edits", exact: true })
    .click();
  const backup = await download;
  const data = JSON.parse(await fs.readFile((await backup.path())!, "utf8"));
  expect(data.name).toBe("Keep these edits");
  expect(data.clips[0].title).toBe("A retained clip");
  await page
    .getByRole("button", { name: "Remove video copy", exact: true })
    .click();
  await expect(
    page.getByText(/Remove this browser’s video copy/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep video", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Remove stored video", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Remove video copy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove stored video", exact: true })
    .click();
  await expect(page.getByText(/Stored video removed/)).toBeVisible();
  await expect(page.getByText(/No video copy stored/)).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "A retained clip",
  );
  await page.reload();
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "A retained clip",
  );
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(fixture);
  await expect(page.getByText("Source video attached.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Device storage", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove video copy", exact: true }),
  ).toBeVisible();
});

test("browser persistence denial is reported accurately", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, "persisted", {
      value: async () => false,
    });
    Object.defineProperty(navigator.storage, "persist", {
      value: async () => false,
    });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Device storage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Request persistent storage", exact: true })
    .click();
  await expect(
    page.getByText(/The browser did not grant persistent storage/),
  ).toBeVisible();
});
