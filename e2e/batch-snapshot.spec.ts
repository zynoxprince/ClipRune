import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { createProject } from "../src/lib/types";

type BatchProbeWindow = Window & {
  __batchProbe: {
    recorders: number;
    captions: string[][];
    urls: string[];
    revoked: string[];
    finishSpeech: () => void;
    speechReady: boolean;
  };
};

async function installProbe(page: Page) {
  await page.addInitScript(() => {
    const state = {
      recorders: 0,
      captions: [] as string[][],
      urls: [] as string[],
      revoked: [] as string[],
      speechReady: false,
      finishSpeech: () => {},
    };
    (window as unknown as BatchProbeWindow).__batchProbe = state;
    const nativeStart = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      state.recorders++;
      state.captions.push([]);
      return nativeStart.apply(this, args);
    };
    const nativeFill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      // Observe real detached export canvases, not the editor preview.
      if (!this.canvas.isConnected && state.recorders > 0)
        state.captions[state.recorders - 1].push(args[0]);
      return nativeFill.apply(this, args);
    };
    const createUrl = URL.createObjectURL;
    URL.createObjectURL = function (source) {
      const url = createUrl.call(this, source);
      state.urls.push(url);
      return url;
    };
    const revokeUrl = URL.revokeObjectURL;
    URL.revokeObjectURL = function (url) {
      state.revoked.push(url);
      return revokeUrl.call(this, url);
    };
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-transcription")
        return new NativeWorker(url, options);
      const worker = {
        onmessage: null as ((event: { data: unknown }) => void) | null,
        onerror: null,
        terminate() {},
        postMessage(message: { type: string; jobId: string }) {
          if (message.type !== "transcribe-source")
            throw new Error("This fixture must not request fallback audio.");
          const deliver = worker.onmessage;
          state.speechReady = true;
          state.finishSpeech = () =>
            deliver?.({
              data: {
                type: "complete",
                jobId: message.jobId,
                output: {
                  text: "NEWER",
                  chunks: [{ text: "NEWER", timestamp: [0, 6] }],
                },
              },
            });
        },
      };
      return worker;
    } as unknown as typeof Worker;
  });
}

async function downloadZip(page: Page, count: number) {
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", {
      name: `Download ${count} completed as ZIP`,
      exact: true,
    })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("Batch snapshot-clips.zip");
  const files = unzipSync(
    new Uint8Array(await fs.readFile((await download.path())!)),
  );
  return {
    files,
    captions: Object.entries(files)
      .filter(([name]) => name.endsWith(".srt"))
      .map(([name, bytes]) => ({ name, text: strFromU8(bytes) })),
    manifest: JSON.parse(strFromU8(files["manifest.json"])),
  };
}

test("a cancelled batch and its retries keep the caption snapshot while a new batch uses newer speech", async ({
  page,
}) => {
  await installProbe(page);
  const project = createProject(
    "Batch snapshot",
    6,
    "test-video.mp4",
    320,
    180,
  );
  project.cues = [{ id: "original", start: 0, end: 6, text: "ORIGINAL" }];
  project.clips = [
    {
      id: "first",
      title: "First moment",
      start: 0,
      end: 1.3,
      appearance: { aspect: "1:1", captionStyle: "clean" },
    },
    { id: "second", title: "Second moment", start: 1.3, end: 3.8 },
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
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await page
    .getByRole("button", { name: "On-device transcription", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Download model & transcribe", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as BatchProbeWindow).__batchProbe.speechReady,
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();

  await page.getByRole("button", { name: "Batch export", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Format", { exact: true }).selectOption("webm");
  await dialog
    .getByLabel("Export method", { exact: true })
    .selectOption("capture");
  await dialog
    .getByRole("button", { name: "Export selected", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as BatchProbeWindow).__batchProbe.recorders,
      ),
    )
    .toBe(1);
  const ownedUrl = await page.evaluate(() =>
    (window as unknown as BatchProbeWindow).__batchProbe.urls.at(-1)!,
  );
  await page.evaluate(() =>
    (window as unknown as BatchProbeWindow).__batchProbe.finishSpeech(),
  );
  await expect(
    dialog.getByText(/This batch keeps its original captions and framing/),
  ).toBeVisible();
  for (const label of ["Format", "Export method", "Resolution"])
    await expect(dialog.getByLabel(label, { exact: true })).toBeDisabled();

  // Keep the first real video, cancel during the second, and package the subset.
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as BatchProbeWindow).__batchProbe.recorders,
      ),
    )
    .toBe(2);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    dialog.getByRole("button", {
      name: "Download 1 completed as ZIP",
      exact: true,
    }),
  ).toBeEnabled();
  const subset = await downloadZip(page, 1);
  expect(subset.captions).toHaveLength(1);
  expect(subset.captions[0].text).toContain("ORIGINAL");
  expect(subset.captions[0].text).not.toContain("NEWER");
  expect(subset.manifest.clips).toMatchObject([
    { id: "first", width: 720, height: 720, format: "webm" },
  ]);
  const video = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Download First moment", exact: true })
    .click();
  expect(
    new Uint8Array(await fs.readFile((await (await video).path())!)),
  ).toEqual(subset.files["01 - First moment.webm"]);

  for (const label of ["Format", "Export method", "Resolution"])
    await expect(dialog.getByLabel(label, { exact: true })).toBeDisabled();
  await dialog
    .getByRole("button", { name: "Continue batch", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", {
      name: "Download 2 completed as ZIP",
      exact: true,
    }),
  ).toBeEnabled({ timeout: 20000 });
  const complete = await downloadZip(page, 2);
  expect(complete.captions).toHaveLength(2);
  for (const caption of complete.captions) {
    expect(caption.text).toContain("ORIGINAL");
    expect(caption.text).not.toContain("NEWER");
  }
  expect(complete.manifest.clips[1]).toMatchObject({
    id: "second",
    width: 720,
    height: 1280,
    format: "webm",
  });
  expect((await downloadZip(page, 2)).captions).toEqual(complete.captions);
  const rendered = await page.evaluate(
    () => (window as unknown as BatchProbeWindow).__batchProbe.captions,
  );
  expect(rendered[0].join(" ")).toContain("ORIGINAL");
  expect(rendered[2].join(" ")).toContain("ORIGINAL");
  expect(rendered.flat().join(" ")).not.toContain("NEWER");

  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        (url) =>
          (window as unknown as BatchProbeWindow).__batchProbe.revoked.includes(
            url,
          ),
        ownedUrl,
      ),
    )
    .toBe(true);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "NEWER",
  );
  // Closing releases the batch snapshot; the next batch takes current edits.
  await page.getByRole("button", { name: "Batch export", exact: true }).click();
  await dialog.getByLabel("Format", { exact: true }).selectOption("webm");
  await dialog
    .getByLabel("Export method", { exact: true })
    .selectOption("capture");
  await dialog.getByRole("checkbox").nth(1).uncheck();
  await dialog
    .getByRole("button", { name: "Export selected", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", {
      name: "Download 1 completed as ZIP",
      exact: true,
    }),
  ).toBeEnabled({ timeout: 20000 });
  const fresh = await downloadZip(page, 1);
  expect(fresh.captions[0].text).toContain("NEWER");
  expect(fresh.captions[0].text).not.toContain("ORIGINAL");
  expect(
    await page.evaluate(() =>
      (window as unknown as BatchProbeWindow).__batchProbe.captions[3].join(
        " ",
      ),
    ),
  ).toContain("NEWER");
});
