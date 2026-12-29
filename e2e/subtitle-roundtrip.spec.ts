import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fromMenu, unfold } from "./helpers/menu";
import { renameClip } from "./helpers/clips";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

async function importVideo(page: Page, source: string) {
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(source);
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    path.basename(source, ".mp4"),
  );
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
}

async function chooseSubtitles(
  page: Page,
  name: string,
  buffer: Buffer,
  replace = false,
) {
  if (replace)
    await fromMenu(page, "Replace all captions", "More for captions");
  else
    await page
      .getByRole("button", { name: "Add transcript", exact: true })
      .click();
  await page
    .getByRole("button", { name: "Import transcript", exact: true })
    .click();
  await page.getByLabel("Import subtitle file", { exact: true }).setInputFiles({
    name,
    mimeType: "application/x-subrip",
    buffer,
  });
}

test("imported literal subtitle text survives editing, clip-relative SRT download and reimport", async ({
  page,
}, testInfo) => {
  const trimmedSource = testInfo.outputPath("roundtrip-trimmed.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    "1",
    "-i",
    fixture,
    "-t",
    "4",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    trimmedSource,
  ]);
  await page.goto("/");
  await importVideo(page, fixture);
  const original = [
    "1",
    "00:00:00,500 --> 00:00:02,250",
    "Press &lt;Enter&gt; &amp; continue.",
    "&lt;b&gt;literal bold&lt;/b&gt; — 你好 🌍",
    "",
    "2",
    "00:00:02,500 --> 00:00:05,500",
    "<b>Bold <i>and italic</i></b> café.",
    "مرحبا 世界",
    "",
    "3",
    "00:00:05,500 --> 00:00:06,000",
    "Outside the selected clip.",
    "",
  ].join("\n");
  await chooseSubtitles(page, "literal-source.srt", Buffer.from(original));
  const firstText = "Press <Enter> & continue. <b>literal bold</b> — 你好 🌍";
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    firstText,
  );
  // All that can be done with a caption is there as soon as it is needed.
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveCount(0);
  await page.getByLabel("Caption 1", { exact: true }).click();
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveValue("0.5");
  await expect(page.getByLabel("Caption 1 end seconds")).toHaveValue("2.25");
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "Bold and italic café. مرحبا 世界",
  );
  const edited = "1 < 2 & 3 > 2; <i>literal</i>\n\nمرحبا 世界 🌍";
  await page.getByLabel("Caption 2", { exact: true }).fill(edited);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.getByLabel("Clip end seconds").fill("5");
  await page.getByLabel("Clip start seconds").fill("1");
  await renameClip(page, "Round-trip window");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "SRT captions", exact: true }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("Round-trip window.srt");
  const output = await fs.readFile((await download.path())!);
  // Compare the real downloaded bytes independently of the application parser:
  // literal formatting is escaped, blank payload lines do not split a cue,
  // both partially overlapping captions are clipped to the four-second edit.
  expect(output.toString("utf8")).toBe(
    [
      "1",
      "00:00:00,000 --> 00:00:01,250",
      "Press &lt;Enter&gt; &amp; continue. &lt;b&gt;literal bold&lt;/b&gt; — 你好 🌍",
      "",
      "2",
      "00:00:01,500 --> 00:00:04,000",
      "1 &lt; 2 &amp; 3 &gt; 2; &lt;i&gt;literal&lt;/i&gt;",
      "مرحبا 世界 🌍",
      "",
    ].join("\n"),
  );
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await importVideo(page, trimmedSource);
  await chooseSubtitles(page, download.suggestedFilename(), output);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    firstText,
  );
  await page.getByLabel("Caption 1", { exact: true }).click();
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveValue("0");
  await expect(page.getByLabel("Caption 1 end seconds")).toHaveValue("1.25");
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "1 < 2 & 3 > 2; <i>literal</i> مرحبا 世界 🌍",
  );
  await page.getByLabel("Caption 2", { exact: true }).click();
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveCount(0);
  await expect(page.getByLabel("Caption 2 start seconds")).toHaveValue("1.5");
  await expect(page.getByLabel("Caption 2 end seconds")).toHaveValue("4");
  await expect(page.getByLabel("Caption 3", { exact: true })).toHaveCount(0);
  await expect(page.getByPlaceholder("Search 2 captions…")).toBeVisible();
});

test("excessive subtitle markup reports an error without replacing captions and permits same-name retry", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await importVideo(page, fixture);
  await chooseSubtitles(
    page,
    "original.srt",
    Buffer.from(
      "1\n00:00:01,000 --> 00:00:02,000\nKeep my existing caption.\n",
    ),
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Keep my existing caption.",
  );
  await page.getByLabel("Caption 1", { exact: true }).click();

  // This is only about 70 KB, well below the upload cap, but has 20,002 raw
  // formatting tokens. Reject their allocation even though stripping every
  // balanced pair would leave an otherwise short, valid caption.
  const markup = Buffer.from(
    `1\n00:00:00,000 --> 00:00:03,000\n${"<b></b>".repeat(10_001)}Replacement must be rejected.\n`,
  );
  expect(markup.byteLength).toBeLessThan(2 * 1024 * 1024);
  await chooseSubtitles(page, "retry.srt", markup, true);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toHaveText(
    "A caption contains too much subtitle markup. Simplify its formatting and import it again.",
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Keep my existing caption.",
  );
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveValue("1");
  await expect(page.getByLabel("Caption 1 end seconds")).toHaveValue("2");
  const input = dialog.getByLabel("Import subtitle file", { exact: true });
  await expect(input).toHaveValue("");
  await input.setInputFiles({
    name: "retry.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(
      "1\n00:00:03,000 --> 00:00:04,000\nA safe &amp; successful retry.\n",
    ),
  });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "A safe & successful retry.",
  );
  await page.getByLabel("Caption 1", { exact: true }).click();
  await expect(page.getByLabel("Caption 1 start seconds")).toHaveValue("3");
  await expect(page.getByLabel("Caption 1 end seconds")).toHaveValue("4");
  expect(pageErrors).toEqual([]);
});

test("the words of a whole video can be taken along", async ({ page }) => {
  await page.goto("/");
  await importVideo(page, fixture);
  await chooseSubtitles(
    page,
    "talk.srt",
    Buffer.from(
      "1\n00:00:00,500 --> 00:00:01,500\nNobody tells you\n\n2\n00:00:01,500 --> 00:00:02,250\nthis about coffee.\n\n3\n00:00:05,000 --> 00:00:06,000\nIt is the water.\n",
    ),
  );
  const files: Record<string, string> = {};
  for (const type of ["TXT", "SRT", "VTT"]) {
    const waiting = page.waitForEvent("download");
    await fromMenu(page, `As ${type}`, "More for captions");
    const download = await waiting;
    files[download.suggestedFilename()] = await fs.readFile(
      (await download.path())!,
      "utf8",
    );
  }
  expect(files).toEqual({
    "test-video.txt":
      "[00:00] Nobody tells you this about coffee.\n\n[00:05] It is the water.\n",
    "test-video.srt": expect.stringContaining(
      "3\n00:00:05,000 --> 00:00:06,000\nIt is the water.",
    ),
    "test-video.vtt": expect.stringMatching(/^WEBVTT\n\n1\n00:00:00\.500 --> /),
  });

  // A clip has a text of its own words.
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.getByLabel("Clip end seconds").fill("3");
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Text", exact: true })
    .click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe("Clip 1.txt");
  expect(await fs.readFile((await download.path())!, "utf8")).toBe(
    "Nobody tells you this about coffee.\n",
  );
});

test("a failed export says so where it can be seen", async ({ page }) => {
  await page.goto("/");
  await importVideo(page, fixture);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.captureStream = () => {
      // Browsers use this name for more than what a person cancels.
      throw new DOMException("The recorder was stopped.", "AbortError");
    };
  });
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await unfold(page, "If something looks wrong");
  await page.getByLabel("Export method").selectOption("capture");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const problem = page.getByRole("dialog").getByRole("alert");
  await expect(problem).toHaveText("The recorder was stopped.");
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Export video", exact: true }),
  ).toBeInViewport({ ratio: 1 });
});
