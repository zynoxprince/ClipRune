import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";

const fixture = path.join(process.cwd(), "e2e/fixtures/test-video.mp4");

type SpeechWorker = {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage: (message: { audio: Float32Array }) => void;
  terminate: () => void;
  requests: number;
  audioSamples: number;
  terminated: boolean;
};

type SpeechHarnessWindow = Window & {
  __speechWorkers: SpeechWorker[];
  __decodeCalls: number;
  __firstDecodeReady: boolean;
  __releaseFirstDecode: () => void;
};

async function installSpeechHarness(page: Page, gateFirstDecode = false) {
  await page.addInitScript(
    ({ gateFirstDecode }) => {
      const state = window as unknown as SpeechHarnessWindow;
      state.__speechWorkers = [];
      state.__decodeCalls = 0;
      state.__firstDecodeReady = false;
      state.__releaseFirstDecode = () => {};

      const NativeWorker = window.Worker;
      window.Worker = function (url: string | URL, options?: WorkerOptions) {
        if (options?.name !== "openclip-transcription") {
          return new NativeWorker(url, options);
        }
        const worker: SpeechWorker = {
          onmessage: null,
          onerror: null,
          requests: 0,
          audioSamples: 0,
          terminated: false,
          postMessage(message) {
            worker.requests += 1;
            worker.audioSamples = message.audio.length;
          },
          terminate() {
            // Retain onmessage to simulate an already queued worker event.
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
    { gateFirstDecode },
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
  await page.getByRole("button", { name: "On-device transcription" }).click();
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
        (window as unknown as SpeechHarnessWindow).__speechWorkers[index]
          .audioSamples,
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
      if (!worker.onmessage) throw new Error("Speech worker has no listener");
      worker.onmessage({
        data: {
          type: "complete",
          output: { chunks: [{ text, timestamp: [0, 2] }] },
        },
      });
    },
    { index, text },
  );
}

async function importCaption(page: Page, text: string) {
  await openTranscript(page);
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
  await installSpeechHarness(page, true);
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
  ).toEqual({ decodes: 1, workers: 0 });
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
  ).toEqual({ decodes: 2, workers: 1 });
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveCount(0);
  await expect(page.getByText("0 segments", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await completeWorker(page, 0, "Only the restarted transcription completes.");
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "Only the restarted transcription completes.",
  );
});
