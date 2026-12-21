import AxeBuilder from "@axe-core/playwright";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Find the moments that matter" });

/** A speech worker that waits for its cue, then returns a ready transcript. */
async function stubSpeech(page: Page) {
  await page.addInitScript(() => {
    const chunks = [
      [0.5, 3, " How did you get your first ten customers?"],
      [3.2, 6.6, " I walked into forty shops in one week."],
      [7.4, 8, " Um, okay."],
      [8.4, 10.8, " It was a bit of an adventure."],
    ].map(([start, end, text]) => ({ text, timestamp: [start, end] }));
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-transcription")
        return new NativeWorker(url, options);
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        postMessage({ jobId, model }: { jobId: string; model: string }) {
          Object.assign(window, {
            __speechModel: model,
            __finishSpeech: () =>
              worker.onmessage?.({
                data: { type: "complete", jobId, output: { text: "", chunks } },
              }),
          });
        },
        terminate() {},
      };
      return worker;
    } as unknown as typeof Worker;
  });
}

test("clips are found on the device, styled, and remembered for next time", async ({
  page,
}) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (/analyze|openrouter/.test(request.url())) asked.push(request.url());
  });
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Find clips").click();
  await expect(button(page, "On this device")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    (
      await new AxeBuilder({ page })
        .include("dialog")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await button(page, "10–30 s").click();
  await page.getByLabel("Give them a look").selectOption("podcast");
  await page.getByLabel("Show the title on screen").check();
  await page.getByLabel("Draft a post").check();
  await button(page, "Find my clips").click();

  await expect(page.locator(".toast")).toContainText("on your device");
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, "Clips 3")).toHaveCount(0);
  await expect(page.getByText("CUSTOM").first()).toBeVisible();
  // The new clip is ready: selected, with its title on the picture.
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Effects" })
    .click();
  await expect(page.getByLabel("On-screen title")).not.toHaveValue("");
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Post" })
    .click();
  await expect(page.getByLabel("Post title")).not.toHaveValue("");
  await page.getByRole("button", { name: /^Remove (it|them)$/ }).click();
  await expect(button(page, "Clips 3")).toBeVisible();
  expect(asked).toEqual([]);

  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await button(page, "Find clips").click();
  await expect(button(page, "10–30 s")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Give them a look")).toHaveValue("podcast");
});

test("one click takes a video without captions all the way to clips", async ({
  page,
}) => {
  await stubSpeech(page);
  await page.goto("/");
  await button(page, "Import a video").click();
  await page
    .getByLabel("Upload video")
    .setInputFiles(
      path.join(process.cwd(), "e2e/fixtures/three-tone-video.mp4"),
    );
  await button(page, "Transcribe and find clips").click();
  // Fifteen seconds are not possible in a video of twelve.
  const go = button(page, "Transcribe and find my clips");
  await expect(dialog(page)).toContainText("only 12 seconds long");
  await expect(go).toBeDisabled();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("5");
  await page.getByLabel("Maximum length (seconds)").fill("11");
  await page.getByLabel("Speech model", { exact: true }).selectOption("base");
  await go.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Then ClipRune picks your clips.")).toBeVisible();

  await page.waitForFunction("window.__finishSpeech");
  expect(await page.evaluate("window.__speechModel")).toBe("base");
  await page.evaluate("window.__finishSpeech()");
  await expect(button(page, "Clips 1")).toBeVisible();
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "How did you get your first ten customers?",
  );
  await expect(page.getByLabel("Clip end seconds")).toHaveValue("6.9");
  // Captions and clips are two steps, so the captions survive an undo.
  await button(page, "Undo").click();
  await expect(button(page, "Clips 0")).toBeVisible();
  await button(page, "Transcript").click();
  await expect(page.getByText("7 segments", { exact: true })).toBeVisible();
});

test("nothing new to find is explained, and nothing is added", async ({
  page,
}) => {
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await button(page, "Find clips").click();
  await button(page, "Custom").click();
  await page.getByLabel("Minimum length (seconds)").fill("71");
  await page.getByLabel("Maximum length (seconds)").fill("72");
  // Something that long would mostly repeat the clips of the sample.
  await button(page, "Find my clips").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Nothing new stands out",
  );
  await button(page, "Close dialog").click();
  await expect(button(page, "Clips 3")).toBeVisible();
});

test("AI suggestions get the same finishing touches, which can be undone", async ({
  page,
}) => {
  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      json: {
        clips: [
          {
            title: "A new AI clip",
            start: 0,
            end: 23,
            score: 90,
            reason: "Complete thought.",
            hook: "Start here.",
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await button(page, "Explore a sample").click();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips" })
    .click();
  await button(page, "Find clips").click();
  await button(page, "With AI").click();
  expect(
    await dialog(page).evaluate((d) => d.scrollWidth <= d.clientWidth),
  ).toBe(true);
  await button(page, "Add your key").click();
  await page.getByLabel("OpenRouter API key").fill("test-key");
  await button(page, "Save settings").click();

  await button(page, "Find clips").click();
  await expect(button(page, "With AI")).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Show the title on screen").check();
  await button(page, "Find my clips").click();
  await expect(button(page, "Clips 4")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Style" })
    .click();
  await page
    .getByRole("group", { name: "Clip tools" })
    .getByRole("button", { name: "Effects" })
    .click();
  await expect(page.getByLabel("On-screen title")).toHaveValue("A new AI clip");
  await button(page, "Undo").click();
  await expect(page.getByLabel("On-screen title")).toHaveValue("");
});
