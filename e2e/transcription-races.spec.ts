import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs/promises";
import path from "node:path";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

type SpeechWorker = {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage: (message: {
    type: string;
    jobId: string;
    model?: string;
    language?: string;
    audio?: Float32Array;
  }) => void;
  jobId: string;
  queuedMessage: ((event: { data: unknown }) => void) | null;
  terminate: () => void;
  requests: number;
  sourceRequests: number;
  audioSamples: number;
  terminated: boolean;
  commands: { type: string; model?: string; language?: string }[];
};

type SpeechHarnessWindow = Window & {
  __speechWorkers: SpeechWorker[];
  __decodeCalls: number;
  __firstDecodeReady: boolean;
  __releaseFirstDecode: () => void;
};

async function installSpeechHarness(
  page: Page,
  { gateFirstDecode = false, nativeSource = false } = {},
) {
  await page.addInitScript(
    ({ gateFirstDecode, nativeSource }) => {
      const state = window as unknown as SpeechHarnessWindow;
      state.__speechWorkers = [];
      state.__decodeCalls = 0;
      state.__firstDecodeReady = false;
      state.__releaseFirstDecode = () => {};

      const NativeWorker = window.Worker;
      window.Worker = function (url: string | URL, options?: WorkerOptions) {
        if (options?.name !== "cliprune-transcription") {
          return new NativeWorker(url, options);
        }
        const worker: SpeechWorker = {
          onmessage: null,
          onerror: null,
          requests: 0,
          sourceRequests: 0,
          jobId: "",
          queuedMessage: null,
          audioSamples: 0,
          terminated: false,
          commands: [],
          postMessage(message) {
            worker.commands.push({
              type: message.type,
              model: message.model,
              language: message.language,
            });
            worker.jobId = message.jobId;
            worker.queuedMessage = worker.onmessage;
            if (message.type === "transcribe-source") {
              worker.sourceRequests += 1;
              if (!nativeSource)
                queueMicrotask(() =>
                  worker.onmessage?.({
                    data: {
                      type: "needs-audio",
                      jobId: message.jobId,
                      reason: "Exercise Web Audio fallback.",
                    },
                  }),
                );
              return;
            }
            if (message.type !== "transcribe-audio")
              throw new Error(`Unexpected speech request: ${message.type}`);
            worker.requests += 1;
            worker.audioSamples = message.audio!.length;
          },
          terminate() {
            // queuedMessage preserves a callback captured before helper cleanup.
            worker.terminated = true;
          },
        };
        state.__speechWorkers.push(worker);
        return worker;
      } as unknown as typeof Worker;

      if (gateFirstDecode) {
        const gate = new Promise<void>((resolve) => {
          state.__releaseFirstDecode = resolve;
        });
        const nativeDecode = AudioContext.prototype.decodeAudioData;
        AudioContext.prototype.decodeAudioData = function (bytes: ArrayBuffer) {
          state.__decodeCalls += 1;
          const decoded = nativeDecode.call(this, bytes);
          if (state.__decodeCalls !== 1) return decoded;
          // Finish the real decode before holding its promise. No decoder or
          // speech model is faked beyond this controllable completion boundary.
          return decoded.then(async (audio) => {
            state.__firstDecodeReady = true;
            await gate;
            return audio;
          });
        };
      }
    },
    { gateFirstDecode, nativeSource },
  );
}

async function importVideo(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(fixture);
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page.getByRole("button", { name: "Transcript", exact: true }).click();
}

async function openTranscript(page: Page, hasCaptions = false) {
  await page
    .getByRole("button", {
      name: hasCaptions ? "Replace" : "Add transcript",
      exact: true,
    })
    .first()
    .click();
}

async function startTranscription(page: Page, hasCaptions = false) {
  await openTranscript(page, hasCaptions);
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
}

async function waitForWorker(page: Page, count: number) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const workers = (window as unknown as SpeechHarnessWindow)
          .__speechWorkers;
        return workers.filter((worker) => worker.requests === 1).length;
      }),
    )
    .toBe(count);
  expect(
    await page.evaluate(
      (index) =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers.filter(
          (worker) => worker.requests === 1,
        )[index].audioSamples,
      count - 1,
    ),
  ).toBeGreaterThan(0);
}

async function completeWorker(page: Page, index: number, text: string) {
  await page.evaluate(
    ({ index, text }) => {
      const worker = (window as unknown as SpeechHarnessWindow).__speechWorkers[
        index
      ];
      const deliver = worker.queuedMessage;
      if (!deliver) throw new Error("Speech worker has no queued listener");
      deliver({
        data: {
          type: "complete",
          jobId: worker.jobId,
          output: { text, chunks: [{ text, timestamp: [0, 2] }] },
        },
      });
    },
    { index, text },
  );
}

async function failWorker(page: Page, index: number, message: string) {
  await page.evaluate(
    ({ index, message }) => {
      const worker = (window as unknown as SpeechHarnessWindow).__speechWorkers[
        index
      ];
      if (!worker.queuedMessage)
        throw new Error("Speech worker has no queued listener");
      worker.queuedMessage({
        data: { type: "error", jobId: worker.jobId, message },
      });
    },
    { index, message },
  );
}

async function waitForSourceWorker(page: Page, index: number) {
  await expect
    .poll(() =>
      page.evaluate((index) => {
        const worker = (window as unknown as SpeechHarnessWindow)
          .__speechWorkers[index];
        return (
          worker && {
            sourceRequests: worker.sourceRequests,
            audioRequests: worker.requests,
            terminated: worker.terminated,
          }
        );
      }, index),
    )
    .toEqual({ sourceRequests: 1, audioRequests: 0, terminated: false });
}

async function deliverWaveform(page: Page, index: number, peaks: number[]) {
  await page.evaluate(
    ({ index, peaks }) => {
      const worker = (window as unknown as SpeechHarnessWindow).__speechWorkers[
        index
      ];
      if (!worker.queuedMessage)
        throw new Error("Speech worker has no queued listener");
      worker.queuedMessage({
        data: {
          type: "waveform",
          jobId: worker.jobId,
          waveform: { peaks, duration: 6 },
        },
      });
    },
    { index, peaks },
  );
}

async function readBackup(page: Page) {
  const pending = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const download = await pending;
  const project: {
    name: string;
    cues: { text: string }[];
    waveform?: { peaks: number[]; duration: number };
  } = JSON.parse(await fs.readFile((await download.path())!, "utf8"));
  return { project, filename: download.suggestedFilename() };
}

async function importCaption(page: Page, text: string) {
  await openTranscript(page);
  await page
    .getByRole("button", { name: "Import transcript", exact: true })
    .click();
  await page
    .getByLabel("Or paste a transcript")
    .fill(`1\n00:00:00,000 --> 00:00:03,000\n${text}`);
  await page.getByRole("button", { name: "Use transcript" }).click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(text);
}

test("late speech completion downloads its SRT without replacing newer captions", async ({
  page,
}) => {
  await installSpeechHarness(page);
  await importVideo(page);
  await startTranscription(page);
  await waitForWorker(page, 1);
  await page.getByRole("button", { name: "Close dialog" }).click();

  const newerCaption = "Keep these newer imported captions.";
  await importCaption(page, newerCaption);
  const generatedCaption = "Generated speech from the earlier run.";
  const downloaded = page.waitForEvent("download");
  await completeWorker(page, 0, generatedCaption);
  const srt = await downloaded;
  expect(srt.suggestedFilename()).toBe("test-video-generated.srt");
  const content = await fs.readFile((await srt.path())!, "utf8");
  expect(content).toContain(generatedCaption);
  expect(content).toContain("00:00:00,000 --> 00:00:02,000");
  expect(content).not.toContain(newerCaption);
  await expect(
    page.getByText(
      "Your captions or source changed during transcription. Downloaded the generated SRT without replacing your edits.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    newerCaption,
  );
  await expect(page.getByText("1 segments", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);
});

test("source reattachment cancels speech and ignores a terminated worker's late result", async ({
  page,
}) => {
  await installSpeechHarness(page);
  await importVideo(page);
  const originalCaption = "Original source captions stay here.";
  await importCaption(page, originalCaption);
  await startTranscription(page, true);
  await waitForWorker(page, 1);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );

  // The same six-second bytes pass the duration check while representing a
  // distinct source attachment and Blob identity.
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles({
      name: "replacement.mp4",
      mimeType: "video/mp4",
      buffer: await fs.readFile(fixture),
    });
  await expect(page.getByText("Source video attached.")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);
  await completeWorker(page, 0, "Stale words from the detached source.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    originalCaption,
  );

  await startTranscription(page, true);
  await waitForWorker(page, 2);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const freshCaption = "Fresh speech from replacement source.";
  await completeWorker(page, 1, freshCaption);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    freshCaption,
  );
  // A queued event from the old source also cannot overwrite a newer success.
  await completeWorker(page, 0, "Another obsolete queued completion.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    freshCaption,
  );
  await expect(
    page.getByText(/Your captions or source changed during transcription/),
  ).toHaveCount(0);
  expect(downloads).toEqual([]);
});

test("cancelling audio preparation queues a restart until the native decode finishes", async ({
  page,
}) => {
  await installSpeechHarness(page, { gateFirstDecode: true });
  await importVideo(page);
  await expect(page.getByText("0 segments", { exact: true })).toBeVisible();
  await startTranscription(page);
  await page.waitForFunction(
    () => (window as unknown as SpeechHarnessWindow).__firstDecodeReady,
  );
  await expect(
    page.getByText("Decoding source audio…", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText("Transcription cancelled.")).toBeVisible();
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
  await expect(
    page.getByText("Waiting for earlier audio preparation to finish…", {
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => {
      const state = window as unknown as SpeechHarnessWindow;
      return {
        decodes: state.__decodeCalls,
        workers: state.__speechWorkers.length,
      };
    }),
  ).toEqual({ decodes: 1, workers: 2 });
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  await expect(page.getByText("0 segments", { exact: true })).toBeVisible();

  await page.evaluate(() =>
    (window as unknown as SpeechHarnessWindow).__releaseFirstDecode(),
  );
  await waitForWorker(page, 1);
  expect(
    await page.evaluate(() => {
      const state = window as unknown as SpeechHarnessWindow;
      return {
        decodes: state.__decodeCalls,
        workers: state.__speechWorkers.length,
      };
    }),
  ).toEqual({ decodes: 2, workers: 2 });
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  await expect(page.getByText("0 segments", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await completeWorker(page, 1, "Only the restarted transcription completes.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Only the restarted transcription completes.",
  );
});

test("natural speech success preserves unrelated edits and ignores queued duplicate success", async ({
  page,
}) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  await startTranscription(page);
  await waitForSourceWorker(page, 0);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  const name = "Named while speech was running";
  await page.getByLabel("Project name").fill(name);
  const peaks = [0.2, 1, 0.4];
  await deliverWaveform(page, 0, peaks);
  const caption = "Speech preserves my project name.";
  await completeWorker(page, 0, caption);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    caption,
  );
  await expect(page.getByLabel("Project name")).toHaveValue(name);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);

  // The saved callback represents messages already queued before terminate().
  await deliverWaveform(page, 0, [1, 0, 0, 0]);
  await completeWorker(page, 0, "Duplicate queued words must be discarded.");
  await completeWorker(page, 0, caption);
  const backup = await readBackup(page);
  expect(backup.project.name).toBe(name);
  expect(backup.project.cues.map((cue) => cue.text)).toEqual([caption]);
  expect(backup.project.waveform).toEqual({ peaks, duration: 6 });
  expect(downloads).toEqual([backup.filename]);
  await expect(
    page.getByText(/Your captions or source changed during transcription/),
  ).toHaveCount(0);
});

test("removing the active source cancels speech and ignores its late waveform and completion", async ({
  page,
}) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  const caption = "Keep the existing captions when the source is removed.";
  await importCaption(page, caption);
  await startTranscription(page, true);
  await waitForSourceWorker(page, 0);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );

  await page
    .getByRole("button", { name: "Device storage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove video copy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove stored video", exact: true })
    .click();
  await expect(page.getByText(/No video copy stored/)).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);

  await deliverWaveform(page, 0, [0.3, 1, 0.6]);
  await completeWorker(page, 0, "Removed source speech must not return.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    caption,
  );
  const backup = await readBackup(page);
  expect(backup.project.cues.map((cue) => cue.text)).toEqual([caption]);
  expect(backup.project.waveform).toBeUndefined();
  expect(downloads).toEqual([backup.filename]);
  await openTranscript(page, true);
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  await expect(
    page.getByRole("button", { name: "Download model & transcribe" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toHaveCount(0);
});

test("reopening the same project ignores the previous editor's speech events", async ({
  page,
}) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  const originalCaption = "Saved captions before leaving the editor.";
  await importCaption(page, originalCaption);
  const projectId = new URL(page.url()).searchParams.get("project")!;
  await startTranscription(page, true);
  await waitForSourceWorker(page, 0);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Open test-video", exact: true })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    originalCaption,
  );
  expect(new URL(page.url()).searchParams.get("project")).toBe(projectId);
  await deliverWaveform(page, 0, [1, 0, 0]);
  await completeWorker(
    page,
    0,
    "Old editor completion must not reach the reopened project.",
  );
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    originalCaption,
  );

  await startTranscription(page, true);
  await waitForSourceWorker(page, 1);
  await page.getByRole("button", { name: "Close dialog" }).click();
  const freshCaption = "Fresh speech from the reopened editor.";
  const peaks = [0.25, 1];
  await deliverWaveform(page, 1, peaks);
  await completeWorker(page, 1, freshCaption);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    freshCaption,
  );
  await completeWorker(page, 0, "Another old queued completion.");
  const backup = await readBackup(page);
  expect(backup.project.cues.map((cue) => cue.text)).toEqual([freshCaption]);
  expect(backup.project.waveform).toEqual({ peaks, duration: 6 });
  expect(downloads).toEqual([backup.filename]);
});

test("background speech progress stays visible and can be cancelled from the mobile editor", async ({
  page,
}, testInfo) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  await startTranscription(page);
  await waitForSourceWorker(page, 0);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByText("Transcribing on your device", { exact: true }),
  ).toBeVisible();
  const message = "Transcribing audio on your device… window 2 of 10";
  await page.evaluate((message) => {
    const worker = (window as unknown as SpeechHarnessWindow)
      .__speechWorkers[0];
    worker.queuedMessage?.({
      data: { type: "status", jobId: worker.jobId, message },
    });
  }, message);
  await expect(
    page.getByRole("status").filter({ hasText: message }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("speech-status-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Cancel transcription", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const accessibility = await new AxeBuilder({ page })
    .include(".editor")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("speech-status-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Cancel transcription", exact: true })
    .click();
  await expect(
    page.getByText("Transcription cancelled.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Transcribing on your device", { exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0]
          .terminated,
    ),
  ).toBe(true);
  await deliverWaveform(page, 0, [1, 0, 1]);
  await completeWorker(page, 0, "Cancelled speech cannot return.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  const backup = await readBackup(page);
  expect(backup.project.cues).toEqual([]);
  expect(backup.project.waveform).toBeUndefined();
});

test("speech failures persist across transcript tabs and dialog reopening until resolved", async ({
  page,
}, testInfo) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  await startTranscription(page);
  await waitForSourceWorker(page, 0);
  await page
    .getByRole("button", { name: "Import transcript", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "Preparing audio",
  );
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel", exact: true }),
  ).toBeVisible();
  const message =
    "Transcription failed: The audio decoder could not finish this source.";
  await failWorker(page, 0, "The audio decoder could not finish this source.");
  const failure = page.getByRole("alert").filter({ hasText: message });
  await expect(failure).toBeVisible();
  // A failure must survive the old transient toast's 6.5-second lifetime.
  await page.waitForTimeout(6700);
  await expect(failure).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(failure).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("speech-error-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const accessibility = await new AxeBuilder({ page })
    .include(".editor")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("speech-error-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Review options", exact: true })
    .click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    message,
  );
  await expect(page.getByLabel("Speech model", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Import transcript", exact: true })
    .click();
  await page
    .getByLabel("Or paste a transcript")
    .fill("Replacement words for this video.");
  await page
    .getByRole("button", { name: "Use transcript", exact: true })
    .click();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Replacement words for this video.",
  );
  await expect(failure).toHaveCount(0);
});

test("reattaching a failed speech source and changing editor sessions clear scoped errors", async ({
  page,
}) => {
  await installSpeechHarness(page, { nativeSource: true });
  await importVideo(page);
  await startTranscription(page);
  await waitForSourceWorker(page, 0);
  await failWorker(page, 0, "First source failed.");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "First source failed.",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles({
      name: "replacement.mp4",
      mimeType: "video/mp4",
      buffer: await fs.readFile(fixture),
    });
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Transcription needs attention", { exact: true }),
  ).toHaveCount(0);
  await startTranscription(page);
  await waitForSourceWorker(page, 1);
  await failWorker(page, 0, "Old error after retry must stay ignored.");
  await expect(
    page.getByText("Transcription needs attention", { exact: true }),
  ).toHaveCount(0);
  await failWorker(page, 1, "Replacement source failed.");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Replacement source failed.",
  );
  await page
    .getByRole("button", { name: "Dismiss transcription error", exact: true })
    .click();
  await expect(
    page.getByText("Transcription needs attention", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
  await waitForSourceWorker(page, 2);
  await failWorker(page, 2, "A failure scoped to the current editor.");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open test-video", exact: true })
    .click();
  await expect(page.getByLabel("Project name", { exact: true })).toHaveValue(
    "test-video",
  );
  await failWorker(page, 2, "Old error after reopening must stay ignored.");
  await expect(
    page.getByText("Transcription needs attention", { exact: true }),
  ).toHaveCount(0);
});

test("speech model and language survive fallback and reopening an active job", async ({
  page,
}, testInfo) => {
  await installSpeechHarness(page);
  await importVideo(page);
  await openTranscript(page);
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveValue(
    "tiny",
  );
  await page.getByLabel("Speech model", { exact: true }).selectOption("base");
  await page
    .getByLabel("Spoken language", { exact: true })
    .selectOption("hindi");
  // Whisper cannot write Hindi, so the one that can takes over.
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveValue(
    "indic",
  );
  await expect(
    page.getByRole("button", { name: "Download model & transcribe" }),
  ).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("speech-model-choice.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Download model & transcribe" }),
  ).toBeInViewport({ ratio: 1 });
  const accessibility = await new AxeBuilder({ page })
    .include("dialog")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("speech-model-choice-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
  await waitForWorker(page, 1);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as SpeechHarnessWindow).__speechWorkers[0].commands,
    ),
  ).toEqual([
    { type: "transcribe-source", model: "indic", language: "hindi" },
    { type: "transcribe-audio", model: "indic", language: "hindi" },
  ]);
  await page.getByRole("button", { name: "Close dialog" }).click();
  // On phones the transcript lives under the Clips tab of the bottom bar.
  await page
    .getByRole("navigation", { name: "Editor sections" })
    .getByRole("button", { name: "Clips", exact: true })
    .click();
  await openTranscript(page);
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveValue(
    "indic",
  );
  await expect(page.getByLabel("Speech model", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Spoken language", { exact: true })).toHaveValue(
    "hindi",
  );
  await expect(
    page.getByLabel("Spoken language", { exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Import transcript", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveValue(
    "indic",
  );
  await expect(page.getByLabel("Speech model", { exact: true })).toBeEnabled();
  await expect(page.getByLabel("Spoken language", { exact: true })).toHaveValue(
    "hindi",
  );
  // For another language it is the chosen one again.
  await page
    .getByLabel("Spoken language", { exact: true })
    .selectOption("german");
  await expect(page.getByLabel("Speech model", { exact: true })).toHaveValue(
    "base",
  );
  await expect(
    page.getByText("Transcription needs attention", { exact: true }),
  ).toHaveCount(0);
});

test("a transcription that ends early leaves its captions to use", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = window as unknown as { __awake: number };
    state.__awake = 0;
    WakeLock.prototype.request = async () => {
      state.__awake++;
      return {
        release: async () => void state.__awake--,
      } as unknown as WakeLockSentinel;
    };
  });
  await installSpeechHarness(page, { nativeSource: true });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/long-tone.mp4"));
  await page.getByRole("button", { name: "Transcript", exact: true }).click();

  const awake = () =>
    page.evaluate(() => (window as unknown as { __awake: number }).__awake);
  const hear = (index: number, from: number, to: number) =>
    page.evaluate(
      ({ index, from, to }) => {
        const worker = (window as unknown as SpeechHarnessWindow)
          .__speechWorkers[index];
        const chunks = [];
        for (let start = from; start < to; start += 10)
          chunks.push({
            text: `Heard at ${start}.`,
            timestamp: [start, start + 4],
          });
        worker.queuedMessage?.({
          data: { type: "partial", jobId: worker.jobId, part: { chunks } },
        });
      },
      { index, from, to },
    );

  // Half a minute is quickly made again, so nothing is offered.
  await startTranscription(page);
  await waitForSourceWorker(page, 0);
  expect(await awake()).toBe(1);
  await hear(0, 0, 40);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Cancel transcription" }).click();
  await expect(page.locator(".toast")).toContainText(
    "Transcription cancelled.",
  );
  expect(await awake()).toBe(0);

  await startTranscription(page);
  await waitForSourceWorker(page, 1);
  await hear(1, 0, 40);
  await hear(1, 40, 80);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Cancel transcription" }).click();
  await expect(
    page.getByText("The captions up to 01:14 are ready to use."),
  ).toBeVisible();
  // Words that arrive too late change nothing.
  await hear(1, 80, 90);
  await page.getByRole("button", { name: "Use them" }).click();
  await expect(page.getByText("8 segments", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Heard at 0.",
  );
  await expect(page.getByText("Transcription stopped")).toHaveCount(0);

  // The same goes for one that breaks, seen from within its dialog.
  await startTranscription(page, true);
  await waitForSourceWorker(page, 2);
  await hear(2, 0, 90);
  await failWorker(page, 2, "out of memory");
  await expect(page.getByText("Transcription needs attention")).toBeVisible();
  await expect(page.getByText(/out of memory/)).toBeVisible();
  const accessibility = await new AxeBuilder({ page })
    .include("dialog")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.getByRole("button", { name: "Use them" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("9 segments", { exact: true })).toBeVisible();
  expect(await awake()).toBe(0);
});
