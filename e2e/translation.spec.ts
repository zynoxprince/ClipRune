import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";

const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Translate captions" });
/** Lets a model translate, whatever else this browser can do. */
async function openTranslation(page: Page) {
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await dialog(page).getByRole("button", { name: "AI", exact: true }).click();
}

test("translation survives partial failure and refresh, preserves timing, and supports undo", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  const srt = Array.from(
    { length: 40 },
    (_, i) =>
      `${i + 1}\n00:00:${String(i).padStart(2, "0")},000 --> 00:00:${String(i + 1).padStart(2, "0")},000\nLine ${i + 1}\n`,
  ).join("\n");
  await page.getByLabel("Or paste a transcript").fill(srt);
  await page.getByRole("button", { name: "Use transcript" }).click();
  let requests = 0;
  const lengths: number[] = [];
  await page.route("**/api/translate", async (route) => {
    requests++;
    const data = route.request().postDataJSON();
    lengths.push(data.cues.length);
    if (requests === 2) {
      await route.fulfill({
        status: 429,
        json: { error: "Test rate limit. Resume later." },
      });
      return;
    }
    await route.fulfill({
      json: {
        cues: data.cues.map((c: { id: string; text: string }) => ({
          id: c.id,
          text: c.text.replace("Line", "Línea"),
        })),
        cost: 0.001,
      },
    });
  });
  await openTranslation(page);
  await page.getByLabel("Only what your clips say").uncheck();
  await page.getByRole("button", { name: "Translate 40 captions" }).click();
  await expect(page.getByText("Test rate limit. Resume later.")).toBeVisible();
  // Nothing of it is seen before somebody wants that.
  await expect(
    page.getByText("30 of 40 captions are done and kept."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Use the 30 that are done" }),
  ).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Line 1",
  );
  await openTranslation(page);
  await page.getByRole("button", { name: "Resume translation" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(lengths).toEqual([30, 10, 10]);
  const inSpanish = page.getByLabel("Caption 1 in Spanish", { exact: true });
  await expect(inSpanish).toHaveValue("Línea 1");
  await expect(
    page.getByLabel("Caption 40 in Spanish", { exact: true }),
  ).toHaveValue("Línea 40");
  await expect(
    page.getByLabel("Caption 1 start seconds", { exact: true }),
  ).toHaveValue("0");
  await expect(
    page.getByLabel("Caption 1 end seconds", { exact: true }),
  ).toHaveValue("1");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Line 1",
  );
  await expect(inSpanish).toBeHidden();
  await openTranslation(page);
  await expect(page.getByText("Using it costs nothing.")).toBeVisible();
  await page.getByRole("button", { name: "Use the saved translation" }).click();
  // Only what clips say was open, and the others are there just the same.
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.getByLabel("Caption 40 in Spanish", { exact: true }),
  ).toHaveValue("Línea 40");
  expect(lengths).toHaveLength(3);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const file = await download;
  const project = JSON.parse(await fs.readFile((await file.path())!, "utf8"));
  expect(project.translations[0].translated).toHaveLength(40);
  expect(project.translations[0].cost).toBe(0.002);
  expect(project.captionLanguage).toBe("Spanish");
  expect(project.cues[39]).toMatchObject({
    ...{ start: 39, end: 40, text: "Line 40" },
    translated: { Spanish: "Línea 40" },
  });
  expect(JSON.stringify(project)).not.toContain("test-translation-key");
  await expect(page.getByText("Saved on this device")).toBeVisible();
  const url = new URL(page.url());
  url.searchParams.set("translation", project.translations[0].id);
  await page.goto(url.href);
  await expect(dialog(page)).toBeVisible();
  // Everything is translated already, and still this shows what it was.
  const review = page.getByRole("group", {
    name: "What was said, and its translation",
  });
  await expect(review.getByText("Línea 40")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Show Spanish" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page).not.toHaveURL(/translation=/);
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page).not.toHaveURL(/project=/);
});

test("whoever adds a key for a translation comes back to it", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await openTranslation(page);
  await dialog(page).getByLabel("Translate into").selectOption("French");
  await page.getByRole("button", { name: "Add your OpenRouter key" }).click();
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(dialog(page).getByLabel("Translate into")).toHaveValue("French");
  await expect(
    dialog(page).getByRole("button", { name: /^Translate \d+ captions$/ }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  // Nobody who opens the settings for something else ends up there.
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("translation cancellation retains originals and refuses to overwrite later edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  const original = await page
    .getByLabel("Caption 1", { exact: true })
    .inputValue();
  let release: () => void = () => {};
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route("**/api/translate", async (route) => {
    started = true;
    await blocked;
    await route
      .fulfill({
        json: {
          cues: route
            .request()
            .postDataJSON()
            .cues.map((c: { id: string; text: string }) => ({
              id: c.id,
              text: "Traducción: " + c.text,
            })),
        },
      })
      .catch(() => {});
  });
  await openTranslation(page);
  await page.getByLabel("Only what your clips say").uncheck();
  await page.getByRole("button", { name: "Translate 12 captions" }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole("button", { name: "Stop translation" }).click();
  await expect(
    page.getByRole("button", { name: "Resume translation" }),
  ).toBeVisible();
  release();
  await page.getByRole("button", { name: "Resume translation" }).click();
  await expect(dialog(page)).toBeHidden();
  const inSpanish = (number: number) =>
    page.getByLabel(`Caption ${number} in Spanish`, { exact: true });
  await expect(inSpanish(1)).toHaveValue(`Traducción: ${original}`);
  // What was said is still there, and what somebody makes of it, too.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    original,
  );
  await page.getByLabel("Caption 1", { exact: true }).fill("A newer edit");
  await openTranslation(page);
  await page.getByLabel("Only what your clips say").uncheck();
  await expect(
    page.getByText("You have a translation of 11 captions already."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Use the saved translation" }).click();
  // The new words have never been translated.
  await expect(
    page.getByRole("button", { name: "Translate 1 caption" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(inSpanish(1)).toHaveValue("");
  await expect(inSpanish(2)).toHaveValue(/^Traducción: /);
});
