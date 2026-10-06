import { test, expect } from "@playwright/test";
import { demoProject } from "../src/lib/demo";
import path from "node:path";
test("long transcripts paginate, search all captions, and jump to the playhead", async ({
  page,
}) => {
  const project = demoProject();
  project.duration = 200;
  project.cues = Array.from({ length: 120 }, (_, i) => ({
    id: `cue-${i}`,
    start: i,
    end: i + 1,
    text: `Caption number ${i + 1}`,
  }));
  await page.goto("/");
  await page
    .getByRole("button", { name: "New project", exact: true })
    .first()
    .click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "long-transcript.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await expect(page.locator(".transcript-list textarea")).toHaveCount(50);
  await expect(page.getByText("1–50 of 120", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next caption page" }).click();
  await expect(page.getByLabel("Caption 51", { exact: true })).toHaveValue(
    "Caption number 51",
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  await page
    .getByLabel("Caption 51", { exact: true })
    .fill("Edited on page two");
  await page.getByLabel("Search transcript").fill("Caption number 119");
  await expect(page.getByLabel("Caption 119", { exact: true })).toBeVisible();
  await expect(page.locator(".transcript-list textarea")).toHaveCount(1);
  await page.getByLabel("Search transcript").fill("");
  await page.getByLabel("Video playhead").fill("110.5");
  await page.getByRole("button", { name: "At playhead", exact: true }).click();
  await expect(
    page.getByLabel("Caption 111", { exact: true }),
  ).toBeInViewport();
  await page.getByLabel("Search transcript").fill("Edited on page two");
  await expect(page.getByLabel("Caption 51", { exact: true })).toHaveValue(
    "Edited on page two",
  );
});

test("waveform uses real decoded audio and survives refresh", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await page
    .getByRole("button", { name: "Show audio waveform", exact: true })
    .click();
  await expect(
    page.getByText("Relative audio level · captions below"),
  ).toBeVisible();
  const pathData = await page.locator(".audio-peaks").getAttribute("d");
  expect(pathData?.length).toBeGreaterThan(1000);
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator(".audio-peaks")).toHaveAttribute("d", pathData!);
  await expect(
    page.getByRole("button", { name: "Show audio waveform", exact: true }),
  ).toHaveCount(0);
});
