import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import { demoProject } from "../src/lib/demo";
import {
  encodedProjectBytes,
  MAX_PROJECT_BACKUP_BYTES,
} from "../src/lib/project-backup";

test("near-limit projects block extra edits and paid requests, archive history, and regain space", async ({
  page,
}) => {
  const project = demoProject();
  project.name = "Near limit";
  project.analyses = [
    {
      id: "old-result",
      createdAt: Date.now(),
      model: "test/archive",
      status: "complete",
      focus: "",
      minDuration: 15,
      maxDuration: 60,
      count: 1,
      clips: [
        {
          id: "old-clip",
          title: "Archived suggestion",
          start: 0,
          end: 20,
          reason: "",
        },
      ],
    },
  ];
  // A valid legacy history record fills the real shared byte budget without
  // rendering thousands of artificial caption rows in this browser check.
  const payloadLength =
    MAX_PROJECT_BACKUP_BYTES - encodedProjectBytes(project) - 100;
  project.analyses[0].clips[0].reason = "x".repeat(payloadLength);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "near-limit.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByLabel("Project name").fill("n".repeat(300));
  await expect(page.getByLabel("Project name")).toHaveValue("Near limit");
  await expect(page.locator(".toast")).toContainText("20 MB");
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-budget-no-charge");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  let requests = 0;
  await page.route("**/api/analyze", (route) => {
    requests++;
    return route.fulfill({ json: { clips: [] } });
  });
  await page
    .getByRole("button", { name: "Find clips with AI", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Find my clips", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "20 MB",
  );
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page
    .getByRole("button", { name: "Analysis history", exact: true })
    .click();
  const archived = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download result JSON", exact: true })
    .click();
  const archive = JSON.parse(
    await fs.readFile((await (await archived).path())!, "utf8"),
  );
  expect(archive.kind).toBe("analysis-result");
  expect(archive.run.clips[0].reason).toHaveLength(payloadLength);
  await page
    .getByRole("button", { name: "Delete saved result", exact: true })
    .click();
  await page.getByRole("button", { name: "Keep result", exact: true }).click();
  await expect(page.getByText("test/archive", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Delete saved result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(
    page.getByText("Your next good idea starts here.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Clips 3", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Project name").fill("Room for the next edit");
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const file = (await (await saved).path())!;
  const backup = JSON.parse(await fs.readFile(file, "utf8"));
  expect(backup.name).toBe("Room for the next edit");
  expect(backup.analyses).toEqual([]);
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file").setInputFiles(file);
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Room for the next edit",
  );
});
