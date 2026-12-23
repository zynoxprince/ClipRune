import { expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
  ".webm": "video/webm",
};

/** Lets files go over the window, the way a person would. */
export async function dropFiles(
  page: Page,
  files: readonly string[],
  /** Something to look at while they are over the window. */
  above?: () => Promise<void>,
) {
  const content = await Promise.all(
    files.map(async (file) => ({
      name: path.basename(file),
      type: TYPES[path.extname(file)] ?? "",
      bytes: (await fs.readFile(file)).toString("base64"),
    })),
  );
  const dataTransfer = await page.evaluateHandle((files) => {
    const transfer = new DataTransfer();
    for (const { name, type, bytes } of files) {
      const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
      transfer.items.add(new File([data], name, { type }));
    }
    return transfer;
  }, content);
  await page.dispatchEvent("body", "dragenter", { dataTransfer });
  await page.dispatchEvent("body", "dragover", { dataTransfer });
  await above?.();
  await page.dispatchEvent("body", "drop", { dataTransfer });
  await expect(page.locator(".drop-overlay")).toHaveCount(0);
}
