import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

test("navigation waits for reattachment and preserves the latest edits and source video", async ({
  page,
}) => {
  await page.addInitScript(`{
    const delayed = new WeakSet();
    const completions = [];
    window.__delayNextReattach = false;
    window.__reattachCompletionPending = false;
    window.__releaseReattachCompletion = () => {
      window.__reattachCompletionPending = false;
      for (const complete of completions.splice(0)) complete();
    };
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, ...rest) {
      if (this.name === 'media' && window.__delayNextReattach && value instanceof Blob) {
        window.__delayNextReattach = false;
        delayed.add(this.transaction);
      }
      return originalPut.call(this, value, ...rest);
    };
    const originalAdd = IDBTransaction.prototype.addEventListener;
    IDBTransaction.prototype.addEventListener = function(type, listener, options) {
      const transaction = this;
      if (type === 'complete' && typeof listener === 'function') {
        return originalAdd.call(this, type, function(event) {
          if (delayed.has(transaction)) {
            window.__reattachCompletionPending = true;
            completions.push(() => listener.call(transaction, event));
          } else listener.call(transaction, event);
        }, options);
      }
      return originalAdd.call(this, type, listener, options);
    };
  }`);
  const source = await fs.readFile(
    path.join(process.cwd(), "e2e/fixtures/test-video.mp4"),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles({
    name: "original.mp4",
    mimeType: "video/mp4",
    buffer: source,
  });
  await page.getByLabel("Project name").fill("Reattach navigation race");
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  const id = new URL(page.url()).searchParams.get("project")!;
  await page
    .getByRole("button", { name: "Device storage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove video copy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove stored video", exact: true })
    .click();
  await expect(page.getByText(/No video copy stored/)).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();

  await page.evaluate("window.__delayNextReattach = true");
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles({
      name: "replacement.mp4",
      mimeType: "video/mp4",
      buffer: source,
    });
  await page.waitForFunction("window.__reattachCompletionPending === true");
  await page.getByLabel("Project name").fill("Edited during reattach");
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Edited during reattach",
  );
  await expect(page).toHaveURL(new RegExp(`project=${id}`));
  expect(await page.evaluate("window.__reattachCompletionPending")).toBe(true);
  await page.evaluate("window.__releaseReattachCompletion()");
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open Edited during reattach", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Edited during reattach",
  );
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await expect(
    page.getByText("replacement.mp4", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeEnabled();

  const stored = await page.evaluate(async (projectId) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("openclip-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const transaction = database.transaction(
        ["metadata", "media"],
        "readonly",
      );
      const read = (store: string) =>
        new Promise<unknown>((resolve, reject) => {
          const request = transaction.objectStore(store).get(projectId);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const [project, media] = await Promise.all([
        read("metadata"),
        read("media"),
      ]);
      if (!(media instanceof Blob))
        throw new Error("Reattached media is missing.");
      const hash = await crypto.subtle.digest(
        "SHA-256",
        await media.arrayBuffer(),
      );
      return {
        name: (project as { name: string }).name,
        fileName: (project as { fileName: string }).fileName,
        size: media.size,
        sha256: Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join(""),
      };
    } finally {
      database.close();
    }
  }, id);
  expect(stored).toEqual({
    name: "Edited during reattach",
    fileName: "replacement.mp4",
    size: source.byteLength,
    sha256: createHash("sha256").update(source).digest("hex"),
  });
});
