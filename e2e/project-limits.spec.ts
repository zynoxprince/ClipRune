import { test, expect } from "@playwright/test";
import { fromMenu } from "./helpers/menu";

test("oversized captions are rejected without replacing the transcript", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  const original = await page
    .getByLabel("Caption 1", { exact: true })
    .inputValue();
  await fromMenu(page, "Replace all captions", "More for captions");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Or paste a transcript").fill("x".repeat(20001));
  await dialog
    .getByRole("button", { name: "Use transcript", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("20,000");
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    original,
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveAttribute(
    "maxlength",
    "20000",
  );
});
