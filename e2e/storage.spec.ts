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

test("whoever leaves device storage early does so when all is done", async ({
  page,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  /** Presses two buttons before anything can happen in between. */
  const pressBoth = async (first: string, second: string) => {
    const [one, two] = await Promise.all(
      [first, second].map((name) => button(name).elementHandle()),
    );
    await page.evaluate(
      ([one, two]) => {
        (one as HTMLElement).click();
        (two as HTMLElement).click();
      },
      [one, two],
    );
  };
  await page.goto("/");
  await button("Import a video").click();
  await page.getByLabel("Upload video").setInputFiles(fixture);
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await button("Device storage").click();
  await button("Remove video copy").click();

  // What failed has to be seen, even if somebody was about to go.
  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (...key) {
      IDBObjectStore.prototype.delete = remove;
      if (this.name === "media") throw new Error("The disk is not there.");
      return remove.apply(this, key);
    };
  });
  await pressBoth("Remove stored video", "Close dialog");
  await expect(page.getByRole("dialog")).toContainText(
    "The disk is not there.",
  );
  await expect(button("Remove stored video")).toBeEnabled();

  // The browser takes its time to say how much room there is now.
  await page.evaluate(() => {
    const { storage } = navigator;
    const estimate = storage.estimate.bind(storage);
    const { promise, resolve } = Promise.withResolvers<void>();
    storage.estimate = () => promise.then(estimate);
    Object.assign(window, { letGo: resolve });
  });
  await button("Remove stored video").click();
  await expect(page.getByText(/Stored video removed/)).toBeVisible();
  await button("Close dialog").click();
  await page.evaluate(() => (window as unknown as { letGo(): void }).letGo());
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".missing-media")).toBeVisible();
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
