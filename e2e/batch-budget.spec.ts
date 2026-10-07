import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { demoProject } from "../src/lib/demo";

type ProbeWindow = Window & {
  __batchBudget: {
    recorders: number;
    syntheticSizes: boolean;
    holdZipRead: boolean;
    videoReads: number;
    releaseRead: () => void;
  };
};

test("an aggregate size failure keeps completed clips, resumes a changed selection, and cancels or retries its ZIP", async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const state = {
      recorders: 0,
      syntheticSizes: true,
      holdZipRead: false,
      videoReads: 0,
      releaseRead: () => {},
    };
    (window as unknown as ProbeWindow).__batchBudget = state;
    const OriginalBlob = window.Blob;
    const realSize = Object.getOwnPropertyDescriptor(
      OriginalBlob.prototype,
      "size",
    )!.get!;
    // Synthetic byte accounting exercises190+20MiB without allocating those
    // files. Existing export tests independently verify real encoded videos.
    window.Blob = class extends OriginalBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (options?.type?.startsWith("video/") && state.recorders === 1)
          Object.defineProperty(this, "size", {
            get: () =>
              state.syntheticSizes ? 190 * 1024 * 1024 : realSize.call(this),
          });
      }
    };
    const slice = OriginalBlob.prototype.slice;
    OriginalBlob.prototype.slice = function (...args) {
      const piece = slice.apply(this, args);
      if (this.type.startsWith("video/")) {
        state.videoReads++;
        if (state.holdZipRead) {
          const read = piece.arrayBuffer.bind(piece);
          piece.arrayBuffer = () =>
            new Promise<ArrayBuffer>((resolve) => {
              state.releaseRead = () => {
                void read().then(resolve);
              };
            });
        }
      }
      return piece;
    };
    window.MediaRecorder = class {
      static isTypeSupported(mime: string) {
        return mime.startsWith("video/mp4");
      }
      state = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {
        const index = ++state.recorders;
        this.state = "recording";
        queueMicrotask(() => {
          const data = new OriginalBlob([`recorded-clip-${index}`]);
          if (index === 2)
            Object.defineProperty(data, "size", { value: 20 * 1024 * 1024 });
          this.ondataavailable?.({ data });
        });
      }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => this.onstop?.());
      }
    } as unknown as typeof MediaRecorder;
  });
  const project = demoProject();
  project.name = "Budget recovery";
  project.duration = 3;
  project.cues = [
    { id: "original", start: 0, end: 3, text: "Keep these captions." },
  ];
  project.clips = [
    { id: "one", title: "First", start: 0, end: 1 },
    { id: "two", title: "Too large", start: 1, end: 2 },
    { id: "three", title: "Smaller", start: 2, end: 3 },
  ];
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file").setInputFiles({
    name: "budget.openclip.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await page.getByRole("button", { name: "Batch export", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Export selected", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("200 MiB size limit");
  await expect(dialog.getByRole("alert")).toContainText(
    "Download completed clips",
  );
  await expect(
    dialog.getByRole("button", { name: "Download First", exact: true }),
  ).toBeEnabled();
  await expect(
    dialog.getByRole("button", { name: "Download Too large", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as ProbeWindow).__batchBudget.recorders,
    ),
  ).toBe(2);
  await dialog.getByRole("checkbox", { name: /Too large/ }).uncheck();
  await dialog
    .getByRole("button", { name: "Continue batch", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", {
      name: "Download 2 completed as ZIP",
      exact: true,
    }),
  ).toBeEnabled();
  expect(
    await page.evaluate(
      () => (window as unknown as ProbeWindow).__batchBudget.recorders,
    ),
  ).toBe(3);
  await expect(
    dialog.getByRole("button", { name: "Download Smaller", exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => {
    const s = (window as unknown as ProbeWindow).__batchBudget;
    s.syntheticSizes = false;
    s.holdZipRead = true;
  });
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  await dialog
    .getByRole("button", { name: "Download 2 completed as ZIP", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as ProbeWindow).__batchBudget.videoReads,
      ),
    )
    .toBe(1);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    dialog.getByRole("button", {
      name: "Download 2 completed as ZIP",
      exact: true,
    }),
  ).toBeEnabled();
  expect(downloads).toEqual([]);
  await page.evaluate(() => {
    const s = (window as unknown as ProbeWindow).__batchBudget;
    s.holdZipRead = false;
    s.releaseRead();
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const waiting = page.waitForEvent("download");
    await dialog
      .getByRole("button", { name: "Download 2 completed as ZIP", exact: true })
      .click();
    const download = await waiting;
    const files = unzipSync(
      new Uint8Array(await fs.readFile((await download.path())!)),
    );
    expect(strFromU8(files["01 - First.mp4"])).toBe("recorded-clip-1");
    expect(strFromU8(files["02 - Smaller.mp4"])).toBe("recorded-clip-3");
    expect(strFromU8(files["01 - First.srt"])).toContain(
      "Keep these captions.",
    );
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    expect(manifest.clips.map((clip: { id: string }) => clip.id)).toEqual([
      "one",
      "three",
    ]);
    // The retry reads both completed files once; its repeated download reuses
    // the successful ZIP instead of building another whole archive.
    expect(
      await page.evaluate(
        () => (window as unknown as ProbeWindow).__batchBudget.videoReads,
      ),
    ).toBe(3);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    (await new AxeBuilder({ page }).include("dialog").analyze()).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("batch-size-recovery-mobile.png"),
    fullPage: true,
  });
});
