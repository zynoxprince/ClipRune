import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { fromMenu } from "./helpers/menu";

async function savedProjectName(page: Page, id: string) {
  return page.evaluate(async (projectId) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("cliprune-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string>((resolve, reject) => {
        const request = database
          .transaction("metadata", "readonly")
          .objectStore("metadata")
          .get(projectId);
        request.onsuccess = () =>
          resolve((request.result as { name: string }).name);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  }, id);
}

test("stale tabs retain local edits for backup and require explicit adoption of the saved project", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore a sample", exact: true })
    .click();
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  const projectUrl = page.url();
  const id = new URL(projectUrl).searchParams.get("project")!;
  const other = await context.newPage();
  await other.goto(projectUrl);
  await expect(other.getByLabel("Project name")).toHaveValue(
    "A different kind of creative workflow",
  );

  await page.getByLabel("Project name").fill("Saved from tab A");
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => savedProjectName(page, id)).toBe("Saved from tab A");
  await other.getByLabel("Project name").fill("Unsaved from tab B");
  await expect(
    other
      .getByRole("alert")
      .filter({ hasText: "This project changed in another tab" }),
  ).toBeVisible();
  await expect(other.getByLabel("Project name")).toHaveValue(
    "Unsaved from tab B",
  );
  expect(await savedProjectName(page, id)).toBe("Saved from tab A");

  const downloaded = other.waitForEvent("download");
  await fromMenu(other, "Download a backup");
  const backup = JSON.parse(
    await fs.readFile((await (await downloaded).path())!, "utf8"),
  );
  expect(backup.name).toBe("Unsaved from tab B");
  expect(await savedProjectName(page, id)).toBe("Saved from tab A");

  await other
    .getByRole("button", { name: "Load saved version…", exact: true })
    .click();
  const confirmation = other.getByRole("dialog", {
    name: "Load saved version?",
    exact: true,
  });
  await expect(confirmation).toBeVisible();
  await expect(other.getByLabel("Project name")).toHaveValue(
    "Unsaved from tab B",
  );
  await confirmation
    .getByRole("button", { name: "Load saved version", exact: true })
    .click();
  await expect(other.getByLabel("Project name")).toHaveValue(
    "Saved from tab A",
  );
  await other.getByLabel("Project name").fill("Saved from tab B after reload");
  await expect(
    other.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => savedProjectName(page, id))
    .toBe("Saved from tab B after reload");
  await expect(
    other
      .getByRole("alert")
      .filter({ hasText: "This project changed in another tab" }),
  ).toHaveCount(0);
  await other.close();
});
