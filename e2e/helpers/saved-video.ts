import { expect, type Page } from "@playwright/test";
import { fromMenu } from "./menu";

/** The file that a project is made of now. */
export async function saveVideo(page: Page, word = "video") {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(page.getByText("Saved on this device")).toBeVisible();
  await fromMenu(page, "Device storage");
  const downloading = page.waitForEvent("download");
  await button(`Save the ${word}`).click();
  const download = await downloading;
  await button("Close dialog").click();
  return { name: download.suggestedFilename(), path: (await download.path())! };
}
