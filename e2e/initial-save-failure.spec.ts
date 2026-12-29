import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs/promises";
import type { Project } from "../src/lib/types";
import { fromMenu } from "./helpers/menu";

type StorageFaultWindow = Window & {
  __initialSaveFault: {
    failures: number;
    restore: () => void;
  };
};

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

for (const creation of ["video import", "sample creation"] as const) {
  test(`${creation} preserves a project when its first save fails and recovers when storage works again`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const recoveredKey = "cliprune:test-initial-storage-recovered";
      const originalPut = IDBObjectStore.prototype.put;
      const fault = {
        failures: 0,
        restore() {
          IDBObjectStore.prototype.put = originalPut;
          sessionStorage.setItem(recoveredKey, "true");
        },
      };
      (window as unknown as StorageFaultWindow).__initialSaveFault = fault;
      if (sessionStorage.getItem(recoveredKey) !== "true") {
        IDBObjectStore.prototype.put = function (...args) {
          if (this.name === "metadata") {
            fault.failures++;
            throw new DOMException("Storage is full", "QuotaExceededError");
          }
          return originalPut.apply(this, args);
        };
      }
    });

    await page.goto("/");
    if (creation === "video import") {
      await page
        .getByRole("button", { name: "Import a video", exact: true })
        .click();
      await page
        .getByLabel("Upload video", { exact: true })
        .setInputFiles(fixture);
    } else {
      await page.getByRole("button", { name: "Explore a sample" }).click();
    }
    const initialName =
      creation === "video import"
        ? "test-video"
        : "A different kind of creative workflow";
    await expect(page.getByLabel("Project name")).toHaveValue(initialName);
    // No successful initial save establishes a project this test could
    // accidentally recover from. Leaving below retries the same failed write.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as StorageFaultWindow).__initialSaveFault
              .failures,
        ),
      )
      .toBeGreaterThanOrEqual(1);
    await expect(page.getByText("Save failed", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Saved on this device", { exact: true }),
    ).not.toBeVisible();
    expect(
      await page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(true);

    const projectUrl = page.url();
    await page.getByRole("button", { name: "Back to projects" }).click();
    await expect(page.locator(".toast")).toContainText(
      "Could not save the project.",
    );
    expect(
      await page.evaluate(
        () =>
          (window as unknown as StorageFaultWindow).__initialSaveFault.failures,
      ),
    ).toBeGreaterThanOrEqual(2);
    await expect(page).toHaveURL(projectUrl);
    await expect(page.getByLabel("Project name")).toHaveValue(initialName);
    await expect(page.getByText("Save failed", { exact: true })).toBeVisible();

    const downloaded = page.waitForEvent("download");
    await fromMenu(page, "Download a backup");
    const backup = JSON.parse(
      await fs.readFile((await (await downloaded).path())!, "utf8"),
    ) as Project;
    expect(backup.id).toBe(new URL(projectUrl).searchParams.get("project"));
    expect(backup.name).toBe(initialName);
    expect(backup.duration).toBeGreaterThan(0);
    if (creation === "video import") {
      expect(backup.fileName).toBe("test-video.mp4");
      expect(backup.width).toBe(320);
      expect(backup.height).toBe(180);
      expect(backup.clips).toEqual([]);
      expect(backup.cues).toEqual([]);
    } else {
      expect(backup.demo).toBe(true);
      expect(backup.clips).toHaveLength(3);
      expect(backup.cues.length).toBeGreaterThan(0);
    }

    await page.evaluate(() =>
      (window as unknown as StorageFaultWindow).__initialSaveFault.restore(),
    );
    const recoveredName = `Recovered project after ${creation}`;
    await page.getByLabel("Project name").fill(recoveredName);
    await expect(
      page.getByText("Saved on this device", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(false);
    await page.reload();
    await expect(page.getByLabel("Project name")).toHaveValue(recoveredName);
    await expect(page).toHaveURL(projectUrl);
    await expect(
      page.getByText("Saved on this device", { exact: true }),
    ).toBeVisible();
    if (creation === "video import") {
      const storedVideoBytes = await page.evaluate(
        (projectId) =>
          new Promise<number>((resolve, reject) => {
            const request = indexedDB.open("cliprune-studio");
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const database = request.result;
              const transaction = database.transaction("media", "readonly");
              const media = transaction.objectStore("media").get(projectId);
              transaction.oncomplete = () => {
                database.close();
                resolve(media.result instanceof Blob ? media.result.size : 0);
              };
              transaction.onabort = () => {
                database.close();
                reject(transaction.error ?? new Error("Video read aborted."));
              };
            };
          }),
        backup.id,
      );
      expect(storedVideoBytes).toBe((await fs.stat(fixture)).size);
      await expect(page.locator(".missing-media")).not.toBeVisible();
      await expect(
        page.getByRole("button", { name: "Play", exact: true }),
      ).toBeEnabled();
    }
  });
}
