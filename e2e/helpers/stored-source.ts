import fs from "node:fs/promises";
import type { Page } from "@playwright/test";

/**
 * Puts a file behind the project that is open, as if it had been there for a
 * long time. Nothing looks at it on its way in. It is used once the page has
 * been loaded anew.
 */
export async function replaceSource(page: Page, file: string) {
  const bytes = (await fs.readFile(file)).toString("base64");
  await page.evaluate(async (bytes) => {
    const id = new URL(location.href).searchParams.get("project")!;
    const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("cliprune-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = database.transaction("media", "readwrite");
    transaction
      .objectStore("media")
      .put(new Blob([data], { type: "video/mp4" }), id);
    await new Promise((resolve) => (transaction.oncomplete = resolve));
    database.close();
  }, bytes);
}
