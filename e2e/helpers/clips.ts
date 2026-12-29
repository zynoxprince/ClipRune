import type { Page } from "@playwright/test";

/** What the selected clip is called, as its card says. */
export const clipTitle = (page: Page) =>
  page.locator("article button[aria-pressed=true] strong");
/** Calls the selected clip something else. */
export async function renameClip(page: Page, title: string) {
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByLabel("Clip title", { exact: true }).fill(title);
  await page.keyboard.press("Enter");
}
