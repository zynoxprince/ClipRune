import { test, expect } from "@playwright/test";
import path from "node:path";
import fs from "node:fs/promises";
import { execFileSync } from "node:child_process";
const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");
test("sample editing, undo, persistence, caption download and project backup", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "A different kind of creative workflow",
  );
  await page.getByLabel("Clip title", { exact: true }).fill("My first clip");
  await page.getByRole("button", { name: "Keep it simple. Clean" }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "MAKE IT HAPPEN Spotlight" }),
  ).toHaveClass(/selected/);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Keep it simple. Clean" }),
  ).toHaveClass(/selected/);
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "1:1 Square", exact: true }).click();
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const captions = page.waitForEvent("download");
  await page.getByRole("button", { name: "SRT captions" }).click();
  const download = await captions;
  expect(download.suggestedFilename()).toBe("My first clip.srt");
  const content = await fs.readFile((await download.path())!, "utf8");
  expect(content).toContain("00:00:00,000");
  expect(content).toContain("For years, I thought");
  await page.getByRole("button", { name: "Close dialog" }).click();
  const backup = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const backupDownload = await backup;
  const data = JSON.parse(
    await fs.readFile((await backupDownload.path())!, "utf8"),
  );
  expect(data.aspect).toBe("1:1");
  expect(data.clips[0].title).toBe("My first clip");
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: "Open A different kind of creative workflow" })
    .click();
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "My first clip",
  );
  expect(errors).toEqual([]);
});
test("real video import, transcript, clipping, and playable video export", async ({
  page,
}) => {
  // Cold FFmpeg WASM startup varies with runner CPU; inspect the actual output
  // instead of imposing a 30-second download deadline on conversion.
  test.setTimeout(90000);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page
    .getByRole("button", { name: "Add transcript", exact: true })
    .first()
    .click();
  await page
    .getByLabel("Or paste a transcript")
    .fill(
      "1\n00:00:00,000 --> 00:00:03,000\nHello from ClipRune.\n\n2\n00:00:03,000 --> 00:00:06,000\nMake something great.",
    );
  await page.getByRole("button", { name: "Use transcript" }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Hello from ClipRune.",
  );
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip end seconds").fill("2");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const output = page.waitForEvent("download", { timeout: 60000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const download = await output;
  expect(download.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  const outputPath = (await download.path())!;
  expect((await fs.stat(outputPath)).size).toBeGreaterThan(10000);
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_name,codec_type,width,height",
        "-of",
        "json",
        outputPath,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(
    probe.streams.find(
      (stream: { codec_type: string }) => stream.codec_type === "video",
    ),
  ).toMatchObject({ codec_name: "h264", width: 720, height: 1280 });
  expect(
    probe.streams.find(
      (stream: { codec_type: string }) => stream.codec_type === "audio",
    ).codec_name,
  ).toBe("aac");
  await download.saveAs(
    "test-results/exported-video." +
      download.suggestedFilename().split(".").pop(),
  );
  await expect(page.getByText("Your video is ready.")).toBeVisible();
});
test("AI connection flow and controlled response updates the clips", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-e2e-key-123456");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.route("**/api/analyze", async (route) => {
    expect(route.request().headers().authorization).toBe(
      "Bearer test-e2e-key-123456",
    );
    await route.fulfill({
      json: {
        usage: { prompt_tokens: 400, completion_tokens: 100, cost: 0.00042 },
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
    });
  });
  await page.getByRole("button", { name: "Find clips with AI" }).click();
  await page.getByRole("button", { name: "Find my clips" }).click();
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "A new AI clip",
  );
  await expect(
    page.getByRole("button", { name: "Clips 4", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Analysis history" }).click();
  await expect(page.getByText("400 input tokens")).toBeVisible();
  await expect(page.getByText("$0.00042 reported cost")).toBeVisible();
  await page.getByRole("button", { name: "Restore suggestions" }).click();
  await expect(
    page.getByRole("button", { name: "Clips 5", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await expect(page.getByLabel("OpenRouter API key")).toHaveValue("");
});
test("mobile layout fits viewport and dialogs remain usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Export clip" }).click();
  await expect(
    page.getByRole("button", { name: "Export video", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});

test("caption search, split, and undo preserve timed text", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByLabel("Search transcript").fill("inspiration");
  await expect(page.getByLabel("Caption 3", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Caption 1", { exact: true })).not.toBeVisible();
  await page.getByLabel("Search transcript").fill("");
  await page.getByLabel("Video playhead").fill("14");
  await page
    .getByRole("button", { name: "Split caption 3 at playhead", exact: true })
    .click();
  await expect(page.getByLabel("Caption 3 end seconds")).toHaveValue("14");
  await expect(page.getByLabel("Caption 4 start seconds")).toHaveValue("14");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Caption 3 end seconds")).toHaveValue("17");
});

test("cancelled exports can be retried without a stale download", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Export clip" }).click();
  await page.getByLabel("Video format").selectOption("webm");
  const downloads: string[] = [];
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  await expect(page.getByText(/Rendering your clip/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Export video", exact: true }),
  ).toBeVisible();
  expect(downloads).toEqual([]);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByLabel("Clip end seconds").fill("12");
  await page.getByRole("button", { name: "Export clip" }).click();
  await page.getByLabel("Video format").selectOption("webm");
  const next = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  expect((await next).suggestedFilename()).toMatch(/\.webm$/);
});

test("project backup can be restored without losing its edits", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByLabel("Clip title", { exact: true }).fill("Portable story");
  await page.getByLabel("Project name", { exact: true }).fill("");
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const file = (await (await saved).path())!;
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file").setInputFiles(file);
  await expect(page.getByLabel("Clip title", { exact: true })).toHaveValue(
    "Portable story",
  );
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "",
  );
});

test("caption brand presets persist and apply to another project", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "Keep it simple. Clean" }).click();
  await page.getByLabel("Text size", { exact: true }).fill("8");
  await page
    .getByRole("button", { name: "Save caption preset", exact: true })
    .click();
  await page.getByLabel("Preset name").fill("My channel");
  await page.getByRole("button", { name: "Confirm save preset" }).click();
  await page.getByRole("button", { name: "Back to projects" }).click();
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page
    .getByLabel("Your caption presets")
    .selectOption({ label: "My channel" });
  await expect(
    page.getByRole("button", { name: "Keep it simple. Clean" }),
  ).toHaveClass(/selected/);
  await expect(page.getByLabel("Text size", { exact: true })).toHaveValue("8");
  await page.reload();
  await expect(
    page
      .getByLabel("Your caption presets")
      .locator("option", { hasText: "My channel" }),
  ).toHaveCount(1);
});

test("batch export creates one ZIP containing both completed videos and captions", async ({
  page,
}, testInfo) => {
  const { demoProject } = await import("../src/lib/demo");
  const project = demoProject();
  project.duration = 3;
  project.cues = [
    { id: "c", start: 0, end: 3, text: "Make something worth sharing." },
  ];
  project.clips = [
    {
      id: "one",
      title: "First moment",
      start: 0,
      end: 1,
      appearance: { aspect: "1:1", captionStyle: "clean" },
    },
    { id: "two", title: "Second moment", start: 1, end: 2 },
  ];
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "batch.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Batch export", exact: true }).click();
  await page.getByLabel("Format", { exact: true }).selectOption("webm");
  await page.getByRole("button", { name: "Export selected" }).click();
  await expect(
    page.getByRole("button", { name: "Download 2 completed as ZIP" }),
  ).toBeEnabled({ timeout: 20000 });
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download 2 completed as ZIP" })
    .click();
  const output = await waiting;
  expect(output.suggestedFilename()).toMatch(/-clips\.zip$/);
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(
    new Uint8Array(await fs.readFile((await output.path())!)),
  );
  expect(Object.keys(files)).toHaveLength(5);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  expect(manifest.clips[0]).toMatchObject({ width: 720, height: 720 });
  expect(manifest.clips[1]).toMatchObject({ width: 720, height: 1280 });
  const mediaPath = testInfo.outputPath("square-clip.webm");
  await fs.writeFile(mediaPath, files["01 - First moment.webm"]);
  const probe = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        mediaPath,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(probe.streams[0]).toMatchObject({ width: 720, height: 720 });
  expect(files["01 - First moment.webm"].length).toBeGreaterThan(1000);
  expect(strFromU8(files["02 - Second moment.srt"])).toContain("00:00:00,000");
});

test("a failed autosave keeps the editor open so edits can be backed up", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await expect(page.getByLabel("Project name")).toBeVisible();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "metadata")
        throw new DOMException("Storage full", "QuotaExceededError");
      return original.apply(this, args);
    };
  });
  await page.getByLabel("Project name").fill("Keep these unsaved edits");
  await expect(page.getByText("Save failed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to projects" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Keep these unsaved edits",
  );
  const backup = page.waitForEvent("download");
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const data = JSON.parse(
    await fs.readFile((await (await backup).path())!, "utf8"),
  );
  expect(data.name).toBe("Keep these unsaved edits");
});

test("background transcription completion preserves newer project edits", async ({
  page,
}) => {
  await page.addInitScript(`{
  const NativeWorker=window.Worker;
  window.Worker=function(url,options){
   if(options?.name==='cliprune-transcription'){const worker={onmessage:null,onerror:null,jobId:'',postMessage(message){this.jobId=message.jobId;},terminate(){}};window.__speechWorker=worker;return worker;}
   return new NativeWorker(url,options);
  };
 }`);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await page
    .getByRole("button", { name: "Add transcript", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "On-device transcription" }).click();
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
  await page.waitForFunction("Boolean(window.__speechWorker)");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByLabel("Project name").fill("Newer project title");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "1:1 Square", exact: true }).click();
  await page.evaluate(
    "window.__speechWorker.onmessage({data:{type:'complete',jobId:window.__speechWorker.jobId,output:{chunks:[{text:'Hello from the background.',timestamp:[0,2]}]}}})",
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Hello from the background.",
  );
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Newer project title",
  );
  await expect(
    page.getByRole("button", { name: "1:1 Square", exact: true }),
  ).toHaveClass(/selected/);
});
