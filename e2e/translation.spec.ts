import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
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
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await page
    .getByRole("button", { name: "New translation", exact: true })
    .click();
  await expect(page.getByText("Test rate limit. Resume later.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeDisabled();
  await page.reload();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-translation-key");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await page.getByRole("button", { name: "Resume translation" }).click();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeEnabled();
  expect(lengths).toEqual([30, 10, 10]);
  await page.getByRole("button", { name: "Apply translated captions" }).click();
  await expect(
    page.getByRole("button", { name: "Restore original captions" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Línea 1",
  );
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
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const file = await download;
  const project = JSON.parse(await fs.readFile((await file.path())!, "utf8"));
  expect(project.translations[0].translated).toHaveLength(40);
  expect(project.translations[0].cost).toBe(0.002);
  expect(JSON.stringify(project)).not.toContain("test-translation-key");
  const url = new URL(page.url());
  url.searchParams.set("translation", project.translations[0].id);
  await page.goto(url.href);
  await expect(
    page.getByRole("dialog", { name: "Translate captions" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page).not.toHaveURL(/translation=/);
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
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await page
    .getByRole("button", { name: "New translation", exact: true })
    .click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole("button", { name: "Stop translation" }).click();
  await expect(
    page.getByRole("button", { name: "Resume translation" }),
  ).toBeVisible();
  release();
  await page.getByRole("button", { name: "Resume translation" }).click();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    original,
  );
  await page.getByLabel("Caption 1", { exact: true }).fill("A newer edit");
  await page
    .getByRole("button", { name: "Translate captions", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Apply translated captions" }),
  ).toBeDisabled();
  await expect(page.getByText(/Your captions have changed/)).toBeVisible();
});
