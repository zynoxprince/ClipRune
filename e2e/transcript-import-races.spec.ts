import { test, expect, type Page } from "@playwright/test";
import { fromMenu } from "./helpers/menu";

type SubtitleRead = { release: () => Promise<void>; fail: () => void };
declare global {
  interface Window {
    __subtitleReads: Record<string, SubtitleRead>;
  }
}

async function gateSubtitleReads(page: Page) {
  await page.addInitScript(() => {
    window.__subtitleReads = {};
    const originalText = File.prototype.text;
    File.prototype.text = function () {
      if (this.name !== "chosen.srt" && this.name !== "second.srt")
        return originalText.call(this);
      const fileName = this.name;
      const readText = () => originalText.call(this);
      return new Promise<string>((resolve, reject) => {
        window.__subtitleReads[fileName] = {
          release: async () => resolve(await readText()),
          fail: () => reject(new Error("Test subtitle read failure")),
        };
      });
    };
  });
}

async function openSampleTranscript(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await fromMenu(page, "Replace all captions", "More for captions");
}

async function chooseSubtitle(page: Page, name: string, caption: string) {
  await page.getByLabel("Import subtitle file").setInputFiles({
    name,
    mimeType: "application/x-subrip",
    buffer: Buffer.from(`1\n00:00:00,000 --> 00:00:03,000\n${caption}\n`),
  });
  await page.waitForFunction(
    (fileName) => Boolean(window.__subtitleReads[fileName]),
    name,
  );
}

async function releaseSubtitle(page: Page, name: string) {
  await page.evaluate(
    (fileName) => window.__subtitleReads[fileName].release(),
    name,
  );
}

test("closing a pending subtitle import prevents it from changing another project", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await gateSubtitleReads(page);
  await openSampleTranscript(page);
  const originalId = new URL(page.url()).searchParams.get("project");
  await chooseSubtitle(page, "chosen.srt", "Old file must never be imported.");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your projects" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Explore a sample", exact: true })
    .click();
  await page.getByLabel("Project name").fill("Different project after closing");
  const currentId = new URL(page.url()).searchParams.get("project");
  expect(currentId).not.toBe(originalId);
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page
    .getByLabel("Caption 1", { exact: true })
    .fill("Keep this newer edit.");
  await releaseSubtitle(page, "chosen.srt");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Keep this newer edit.",
  );
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Different project after closing",
  );
  expect(new URL(page.url()).searchParams.get("project")).toBe(currentId);
  expect(errors).toEqual([]);
});

test("the most recently selected subtitle file wins when reads finish out of order", async ({
  page,
}) => {
  await gateSubtitleReads(page);
  await openSampleTranscript(page);
  await chooseSubtitle(page, "chosen.srt", "Older selected file.");
  await chooseSubtitle(page, "second.srt", "Newest selected file.");
  await releaseSubtitle(page, "second.srt");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Newest selected file.",
  );
  await releaseSubtitle(page, "chosen.srt");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Newest selected file.",
  );
});

test("using pasted text invalidates an earlier file read even if the paste is rejected", async ({
  page,
}) => {
  await gateSubtitleReads(page);
  await openSampleTranscript(page);
  const original = await page
    .getByLabel("Caption 1", { exact: true })
    .inputValue();
  await chooseSubtitle(
    page,
    "chosen.srt",
    "Superseded by the pasted transcript.",
  );
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Or paste a transcript").fill("x".repeat(20001));
  await dialog
    .getByRole("button", { name: "Use transcript", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("20,000");
  await releaseSubtitle(page, "chosen.srt");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("20,000");
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    original,
  );
});

test("subtitle read failures report only the current selection without unhandled errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await gateSubtitleReads(page);
  await openSampleTranscript(page);
  const original = await page
    .getByLabel("Caption 1", { exact: true })
    .inputValue();
  await chooseSubtitle(page, "chosen.srt", "Older file that cannot be read.");
  await chooseSubtitle(page, "second.srt", "Current file that cannot be read.");
  await page.evaluate(() => window.__subtitleReads["chosen.srt"].fail());
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => window.__subtitleReads["second.srt"].fail());
  await expect(dialog.getByRole("alert")).toHaveText(
    "Could not read this subtitle file. Try choosing it again.",
  );
  await dialog
    .getByRole("button", { name: "Close dialog", exact: true })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    original,
  );
  expect(errors).toEqual([]);
});
