import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { createProject } from "../src/lib/types";
import { fromMenu, newProject, unfold } from "./helpers/menu";

type ExportProbeWindow = Window & {
  __exportProbe: {
    recorders: number;
    captions: string[][];
    urls: string[];
    revoked: string[];
    speechReady: boolean;
    finishSpeech: () => void;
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
    (window as unknown as ExportProbeWindow).__exportProbe = state;
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (...args) {
      state.recorders++;
      state.captions.push([]);
      return start.apply(this, args);
    };
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      if (!this.canvas.isConnected && state.recorders)
        state.captions[state.recorders - 1].push(args[0]);
      return fillText.apply(this, args);
    };
    const createUrl = URL.createObjectURL,
      revokeUrl = URL.revokeObjectURL;
    URL.createObjectURL = function (source) {
      const url = createUrl.call(this, source);
      state.urls.push(url);
      return url;
    };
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
            throw new Error("Unexpected fallback request.");
          const deliver = worker.onmessage;
          state.speechReady = true;
          state.finishSpeech = () =>
            deliver?.({
              data: {
                type: "complete",
                jobId: message.jobId,
                output: {
                  text: "NEWER BEFORE NEWER INSIDE",
                  chunks: [
                    { text: "NEWER BEFORE", timestamp: [0.2, 0.9] },
                    { text: "NEWER INSIDE", timestamp: [1.8, 2.8] },
                  ],
                },
              },
            });
        },
      };
      return worker;
    } as unknown as typeof Worker;
  });
}

async function subtitle(page: Page, kind: "SRT" | "VTT") {
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: `${kind} captions`, exact: true })
    .click();
  const result = await waiting;
  expect(result.suggestedFilename()).toBe(
    `Trimmed moment.${kind.toLowerCase()}`,
  );
  return fs.readFile((await result.path())!, "utf8");
}

test("single exports retain caption text and trimmed timing through speech updates, cancellation, and retry", async ({
  page,
}) => {
  await installProbe(page);
  const project = createProject(
    "Single snapshot",
    6,
    "test-video.mp4",
    320,
    180,
  );
  project.cues = [
    { id: "early", start: 0.75, end: 1.5, text: "ORIGINAL EARLY" },
    { id: "late", start: 2.25, end: 3.5, text: "ORIGINAL LATE" },
  ];
  project.clips = [
    {
      id: "clip",
      title: "Trimmed moment",
      start: 1,
      end: 3,
      appearance: { aspect: "1:1", captionStyle: "clean" },
    },
  ];
  await page.goto("/");
  await newProject(page);
  await page.getByLabel("Restore project file").setInputFiles({
    name: "snapshot.cliprune.json",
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
  await fromMenu(page, "Replace all captions", "More for captions");
  await page
    .getByRole("button", { name: "Transcribe audio", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Download model & transcribe", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as ExportProbeWindow).__exportProbe.speechReady,
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(/This export keeps its original captions/),
  ).toHaveCount(0);
  await dialog.getByLabel("Video format", { exact: true }).selectOption("webm");
  await unfold(dialog, "If something looks wrong");
  await dialog
    .getByLabel("Export method", { exact: true })
    .selectOption("capture");
  const firstVideo = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Export video", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as ExportProbeWindow).__exportProbe.recorders,
      ),
    )
    .toBe(1);
  const ownedUrl = await page.evaluate(() =>
    (window as unknown as ExportProbeWindow).__exportProbe.urls.at(-1)!,
  );
  await page.evaluate(() =>
    (window as unknown as ExportProbeWindow).__exportProbe.finishSpeech(),
  );
  await expect(
    dialog.getByText(/This export keeps its original captions and framing/),
  ).toBeVisible();
  expect((await firstVideo).suggestedFilename()).toBe("Trimmed moment.webm");
  await expect(
    dialog.getByRole("button", { name: "Export again", exact: true }),
  ).toBeEnabled();

  for (const kind of ["SRT", "VTT"] as const) {
    const text = await subtitle(page, kind);
    const separator = kind === "VTT" ? "." : ",";
    expect(text).toContain(
      `00:00:00${separator}000 --> 00:00:00${separator}500\nORIGINAL EARLY`,
    );
    expect(text).toContain(
      `00:00:01${separator}250 --> 00:00:02${separator}000\nORIGINAL LATE`,
    );
    expect(text).not.toContain("NEWER");
  }
  // Cancellation does not replace the captured inputs for the next attempt.
  await dialog
    .getByRole("button", { name: "Export again", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as ExportProbeWindow).__exportProbe.recorders,
      ),
    )
    .toBe(2);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Export video", exact: true }),
  ).toBeEnabled();
  const retry = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Export video", exact: true })
    .click();
  expect((await retry).suggestedFilename()).toBe("Trimmed moment.webm");
  expect(await subtitle(page, "SRT")).not.toContain("NEWER");
  const rendered = await page.evaluate(
    () => (window as unknown as ExportProbeWindow).__exportProbe.captions,
  );
  for (const index of [0, 2]) {
    expect(rendered[index].join(" ")).toContain("ORIGINAL EARLY");
    expect(rendered[index].join(" ")).toContain("ORIGINAL LATE");
    expect(rendered[index].join(" ")).not.toContain("NEWER");
  }
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        (url) =>
          (
            window as unknown as ExportProbeWindow
          ).__exportProbe.revoked.includes(url),
        ownedUrl,
      ),
    )
    .toBe(true);
  await expect(page.getByLabel("Caption 1", { exact: true })).toHaveValue(
    "NEWER BEFORE",
  );
  await expect(page.getByLabel("Caption 2", { exact: true })).toHaveValue(
    "NEWER INSIDE",
  );

  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  const fresh = await subtitle(page, "SRT");
  expect(fresh).toContain("00:00:00,800 --> 00:00:01,800\nNEWER INSIDE");
  expect(fresh).not.toContain("NEWER BEFORE");
  expect(fresh).not.toContain("ORIGINAL");
  await dialog.getByLabel("Video format", { exact: true }).selectOption("webm");
  await unfold(dialog, "If something looks wrong");
  await dialog
    .getByLabel("Export method", { exact: true })
    .selectOption("capture");
  const freshVideo = page.waitForEvent("download");
  await dialog
    .getByRole("button", { name: "Export video", exact: true })
    .click();
  await freshVideo;
  const freshRendered = await page.evaluate(() =>
    (window as unknown as ExportProbeWindow).__exportProbe.captions[3].join(
      " ",
    ),
  );
  expect(freshRendered).toContain("NEWER INSIDE");
  expect(freshRendered).not.toContain("ORIGINAL");
});
