import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { createProject, type Project } from "../src/lib/types";
import type {
  FaceFramingInput,
  FaceFramingProgress,
  FaceFramingRequest,
  FaceFramingResponse,
  FaceFramingResult,
} from "../src/lib/face-framing-protocol";

type FaceWorker = {
  onmessage: ((event: { data: FaceFramingResponse }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  queuedMessage: ((event: { data: FaceFramingResponse }) => void) | null;
  input?: FaceFramingInput;
  jobId: string;
  commands: string[];
  terminated: boolean;
  postMessage: (message: FaceFramingRequest) => void;
  terminate: () => void;
};
type FaceHarnessWindow = Window & {
  __faceWorkers: FaceWorker[];
  __faceRevokedUrls: string[];
};

async function installHarness(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as FaceHarnessWindow;
    state.__faceWorkers = [];
    state.__faceRevokedUrls = [];
    const nativeRevoke = URL.revokeObjectURL;
    URL.revokeObjectURL = function (url) {
      state.__faceRevokedUrls.push(url);
      nativeRevoke.call(this, url);
    };
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "openclip-face-framing")
        return new NativeWorker(url, options);
      const worker: FaceWorker = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        queuedMessage: null,
        jobId: "",
        commands: [],
        terminated: false,
        postMessage(message) {
          worker.commands.push(message.type);
          if (message.type === "analyze") {
            worker.input = message.input;
            worker.jobId = message.jobId;
            // Preserve a queued callback even after the helper removes the
            // live listener and terminates the worker.
            worker.queuedMessage = worker.onmessage;
          }
        },
        terminate() {
          worker.terminated = true;
        },
      };
      state.__faceWorkers.push(worker);
      return worker;
    } as unknown as typeof Worker;
  });
}

async function setup(page: Page, testInfo: TestInfo) {
  await installHarness(page);
  const source = testInfo.outputPath("face-colors.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=0xff0000:size=960x540:rate=30:duration=4",
    "-vf",
    "drawbox=x=320:y=0:w=320:h=540:color=0x00ff00:t=fill,drawbox=x=640:y=0:w=320:h=540:color=0x0000ff:t=fill",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    source,
  ]);
  const project: Project = {
    ...createProject("Face framing ownership", 4, "face-colors.mp4", 960, 540),
    captionStyle: "none",
    cropKeyframes: [
      { time: 0, x: 50, y: 50 },
      { time: 4, x: 50, y: 50 },
    ],
    cues: [
      {
        id: "caption",
        start: 0,
        end: 4,
        text: "Keep the existing transcript.",
      },
    ],
    clips: [
      {
        id: "selected",
        title: "Selected face clip",
        start: 1,
        end: 3,
        appearance: {
          accent: "#ccddff",
          cropKeyframes: [
            { time: 1, x: 0, y: 50 },
            { time: 3, x: 0, y: 50 },
          ],
        },
      },
      {
        id: "other",
        title: "Other clip keeps its framing",
        start: 0,
        end: 2,
        appearance: { cropX: 75, cropKeyframes: [] },
      },
    ],
  };
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "faces.openclip.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(source);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Suggest face framing", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Video playhead", { exact: true }).fill("2.4");
  await expect
    .poll(() =>
      page
        .locator(".source-video")
        .evaluate((element) => (element as HTMLVideoElement).currentTime),
    )
    .toBeCloseTo(2.4, 4);
  return { source, project };
}

async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".openclip.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}

async function start(page: Page, index: number) {
  await page
    .getByRole("button", { name: "Suggest face framing", exact: true })
    .click();
  await workerReady(page, index);
  return page.getByRole("dialog", {
    name: "Suggest face framing",
    exact: true,
  });
}

async function workerReady(page: Page, index: number) {
  await expect
    .poll(() =>
      page.evaluate((index) => {
        const worker = (window as unknown as FaceHarnessWindow).__faceWorkers[
          index
        ];
        return worker?.commands;
      }, index),
    )
    .toEqual(["analyze"]);
}

async function progress(
  page: Page,
  index: number,
  stage: FaceFramingProgress["stage"],
  completed = 0,
) {
  await page.evaluate(
    ({ index, stage, completed }) => {
      const worker = (window as unknown as FaceHarnessWindow).__faceWorkers[
        index
      ];
      const input = worker.input!;
      const total = Math.ceil((input.end - input.start) * 2) + 1;
      worker.queuedMessage!({
        data: {
          type: "progress",
          jobId: worker.jobId,
          progress: { stage, completed, total },
        },
      });
    },
    { index, stage, completed },
  );
}

async function complete(
  page: Page,
  index: number,
  status: FaceFramingResult["status"] = "proposal",
) {
  return page.evaluate(
    ({ index, status }) => {
      const worker = (window as unknown as FaceHarnessWindow).__faceWorkers[
        index
      ];
      const input = worker.input!;
      const total = Math.ceil((input.end - input.start) * 2) + 1;
      const result: FaceFramingResult = {
        status,
        points:
          status === "proposal"
            ? [
                { time: input.start, x: 0, y: 50 },
                { time: input.end, x: 100, y: 50 },
              ]
            : [],
        sampledFrames: total,
        detectedFrames: status === "proposal" ? total - 1 : 0,
        multipleFaceFrames: status === "proposal" ? 1 : 0,
        missingFaceFrames: status === "proposal" ? 1 : total,
        missingDecodedFrames: 0,
        maxSimplificationErrorPx: 0,
        warnings:
          status === "proposal"
            ? [
                "Multiple faces were found. Review which face stays in the crop.",
                "Some sampled frames had no detected face; framing holds through those gaps.",
              ]
            : [],
        model: "blazeface-short-range-f16-v1",
        runtime: "mediapipe-tasks-vision-0.10.35",
      };
      worker.queuedMessage!({
        data: { type: "complete", jobId: worker.jobId, result },
      });
      return result;
    },
    { index, status },
  );
}

async function fail(page: Page, index: number, message: string) {
  await page.evaluate(
    ({ index, message }) => {
      const worker = (window as unknown as FaceHarnessWindow).__faceWorkers[
        index
      ];
      worker.queuedMessage!({
        data: { type: "error", jobId: worker.jobId, message },
      });
    },
    { index, message },
  );
}

async function terminated(page: Page, index: number) {
  await expect
    .poll(() =>
      page.evaluate(
        (index) =>
          (window as unknown as FaceHarnessWindow).__faceWorkers[index]
            .terminated,
        index,
      ),
    )
    .toBe(true);
}

async function color(canvas: Locator) {
  return canvas.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const pixel = Array.from(
      canvas
        .getContext("2d")!
        .getImageData(canvas.width / 2, canvas.height / 3, 1, 1).data,
    ).slice(0, 3);
    const greatest = Math.max(...pixel),
      index = pixel.indexOf(greatest);
    return greatest > 200 &&
      pixel.every((value, channel) => channel === index || value < 40)
      ? index
      : -1;
  });
}

test("face analysis progress can be cancelled by every close control and late results stay ignored", async ({
  page,
}, testInfo) => {
  const modelRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/face-framing/"))
      modelRequests.push(request.url());
  });
  const { project } = await setup(page, testInfo);
  for (const [index, close] of ["button", "escape", "close"].entries()) {
    const dialog = await start(page, index);
    await expect(
      dialog.getByRole("button", { name: "Apply to this clip" }),
    ).toBeDisabled();
    await progress(page, index, "loading");
    await expect(dialog.getByRole("status")).toContainText(
      "Loading the face model",
    );
    await progress(page, index, "analyzing", 2);
    await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "2");
    await expect(dialog.getByRole("status")).toContainText(
      "2 / 5 frames sampled",
    );
    await expect(
      dialog.getByRole("button", { name: "Play preview" }),
    ).toBeEnabled();
    const privateUrl = await dialog.locator("video").getAttribute("src");
    expect(privateUrl).not.toBe(
      await page.locator(".source-video").getAttribute("src"),
    );
    if (close === "escape") await page.keyboard.press("Escape");
    else
      await dialog
        .getByRole("button", {
          name: close === "button" ? "Cancel analysis" : "Close dialog",
          exact: true,
        })
        .click();
    await expect(dialog).toHaveCount(0);
    await terminated(page, index);
    expect(
      await page.evaluate(
        (index) =>
          (window as unknown as FaceHarnessWindow).__faceWorkers[index]
            .commands,
        index,
      ),
    ).toEqual(["analyze", "abort"]);
    expect(
      await page.evaluate(
        (url) =>
          (window as unknown as FaceHarnessWindow).__faceRevokedUrls.includes(
            url!,
          ),
        privateUrl,
      ),
    ).toBe(true);
    await complete(page, index);
    await fail(page, index, "Old failure must not reopen the dialog.");
    await expect(dialog).toHaveCount(0);
    expect((await backup(page)).clips).toEqual(project.clips);
  }
  expect(modelRequests).toEqual([]);
});

test("face proposals preview independently and apply only to the selected clip through undo, backup and reload", async ({
  page,
}, testInfo) => {
  const { project } = await setup(page, testInfo);
  const dialog = await start(page, 0);
  const result = await complete(page, 0);
  await terminated(page, 0);
  await expect(dialog.getByRole("status")).toHaveText(
    "2 suggested focus points ready to review.",
  );
  await expect(
    dialog.getByText("Multiple faces", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("No face detected", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog
      .getByRole("list", { name: "Framing review notes" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  const scrub = dialog.getByLabel("Preview position in source video");
  await expect(scrub).toHaveAttribute("min", "1");
  await expect(scrub).toHaveAttribute("max", "3");
  await expect(scrub).toBeEnabled();
  await scrub.fill("2");
  const canvas = dialog.locator(".preview-canvas");
  await expect.poll(() => color(canvas)).toBe(1);
  const original = dialog.getByRole("button", {
    name: "Original",
    exact: true,
  });
  await original.focus();
  await page.keyboard.press("Enter");
  await expect(original).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => color(canvas)).toBe(0);
  await dialog.getByRole("button", { name: "Suggested", exact: true }).click();
  await expect.poll(() => color(canvas)).toBe(1);
  await scrub.focus();
  await page.keyboard.press("Home");
  await expect(scrub).toHaveValue("1");
  await page.keyboard.press("End");
  await expect(scrub).toHaveValue("3");
  await expect.poll(() => color(canvas)).toBe(2);
  await scrub.fill("1.5");
  await dialog
    .getByRole("button", { name: "Play preview", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Pause preview", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      dialog.locator("video").evaluate((element) => {
        const video = element as HTMLVideoElement;
        return video.paused && Math.abs(video.currentTime - 3) < 0.001;
      }),
    )
    .toBe(true);
  await expect(scrub).toHaveValue("3");
  expect(
    await page
      .locator(".source-video")
      .evaluate((element) => (element as HTMLVideoElement).currentTime),
  ).toBeCloseTo(2.4, 4);
  await expect(page.getByLabel("Video playhead", { exact: true })).toHaveValue(
    "2.4",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const apply = dialog.getByRole("button", {
    name: "Apply to this clip",
    exact: true,
  });
  await expect(
    dialog.getByText(/about 12 MB of model and engine files/),
  ).toBeVisible();
  // Scrolling to the review notes must leave their text above the sticky
  // action area, rather than hiding the final warning underneath Apply.
  await dialog.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const lastWarning = dialog
    .getByRole("list", { name: "Framing review notes" })
    .getByRole("listitem")
    .last();
  await expect(lastWarning).toBeInViewport({ ratio: 1 });
  const warningBox = (await lastWarning.boundingBox())!;
  const actionsBox = (await apply.locator("..").boundingBox())!;
  expect(warningBox.y + warningBox.height).toBeLessThanOrEqual(actionsBox.y);
  await expect(apply).toBeInViewport({ ratio: 1 });
  for (const button of [
    apply,
    original,
    dialog.getByRole("button", { name: "Discard", exact: true }),
  ])
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    (
      await new AxeBuilder({ page })
        .include("dialog")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({
    path: testInfo.outputPath("face-framing-mobile.png"),
    fullPage: true,
  });
  const privateUrl = await dialog.locator("video").getAttribute("src");
  await apply.click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(
      (url) =>
        (window as unknown as FaceHarnessWindow).__faceRevokedUrls.includes(
          url!,
        ),
      privateUrl,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  const saved = await backup(page);
  expect(saved.cropKeyframes).toEqual(project.cropKeyframes);
  expect(saved.cues).toEqual(project.cues);
  expect(saved.clips[1]).toEqual(project.clips[1]);
  expect(saved.clips[0]).toEqual({
    ...project.clips[0],
    appearance: {
      ...project.clips[0].appearance,
      cropKeyframes: result.points,
    },
  });
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await backup(page)).clips).toEqual(project.clips);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  expect((await backup(page)).clips).toEqual(saved.clips);
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  expect((await backup(page)).clips).toEqual(saved.clips);
  await page.getByLabel("Video playhead", { exact: true }).fill("3");
  await expect.poll(() => color(page.locator(".preview-canvas"))).toBe(2);
});

test("no-face results and errors preserve manual framing and can be retried or discarded", async ({
  page,
}, testInfo) => {
  const { project } = await setup(page, testInfo);
  const dialog = await start(page, 0);
  await complete(page, 0, "no-faces");
  await expect(dialog.getByRole("status")).toHaveText(
    "No faces detected. Your focus points are unchanged.",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Suggested", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("button", { name: "Analyze again", exact: true })
    .click();
  await workerReady(page, 1);
  await fail(page, 1, "The selected video frame could not be decoded.");
  await expect(dialog.getByRole("alert")).toHaveText(
    "The selected video frame could not be decoded.",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Try again", exact: true }).click();
  await workerReady(page, 2);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await complete(page, 1);
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeDisabled();
  await progress(page, 2, "analyzing", 3);
  await complete(page, 2);
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeEnabled();
  // Make the isolated native video actually fail after a valid proposal has
  // arrived. A ready analysis must not enable Apply with an unreadable preview.
  const brokenUrl = await dialog.locator("video").evaluate((element) => {
    const url = URL.createObjectURL(
      new Blob(["broken preview"], { type: "video/mp4" }),
    );
    const video = element as HTMLVideoElement;
    video.src = url;
    video.load();
    return url;
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Could not preview this video. Try reopening the dialog.",
  );
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate((url) => URL.revokeObjectURL(url), brokenUrl);
  expect((await backup(page)).clips).toEqual(project.clips);
  await start(page, 3);
  await complete(page, 3);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip" }),
  ).toBeEnabled();
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  expect((await backup(page)).clips).toEqual(project.clips);
});

for (const change of ["source", "range", "appearance"] as const) {
  test(`a changed ${change} invalidates face framing and rejects a queued result`, async ({
    page,
  }, testInfo) => {
    const { source, project } = await setup(page, testInfo);
    const dialog = await start(page, 0);
    if (change === "appearance") {
      await complete(page, 0);
      await expect(
        dialog.getByRole("button", { name: "Apply to this clip" }),
      ).toBeEnabled();
    } else await progress(page, 0, "analyzing", 1);

    // Exercise real editor handlers while a proposal is open. Programmatic
    // control events model asynchronous owner changes despite modal inertness;
    // no React state or hook internals are replaced by the test.
    if (change === "source") {
      await page
        .getByLabel("Reattach source video", { exact: true })
        .setInputFiles({
          name: "replacement.mp4",
          mimeType: "video/mp4",
          buffer: await fs.readFile(source),
        });
    } else if (change === "range") {
      await page
        .getByLabel("Clip end seconds", { exact: true })
        .evaluate((element) => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )!.set!.call(element, "2.5");
          element.dispatchEvent(new Event("input", { bubbles: true }));
        });
    } else {
      await page
        .locator(".aspect-grid button")
        .filter({ hasText: "1:1" })
        .evaluate((element) => (element as HTMLButtonElement).click());
    }
    await expect(dialog).toHaveCount(0);
    await terminated(page, 0);
    await complete(page, 0);
    await fail(page, 0, "Old source failure must stay ignored.");
    await expect(dialog).toHaveCount(0);
    const saved = await backup(page);
    expect(saved.clips[0].appearance?.cropKeyframes).toEqual(
      project.clips[0].appearance?.cropKeyframes,
    );
    expect(saved.clips[1]).toEqual(project.clips[1]);
    if (change === "source") expect(saved.fileName).toBe("replacement.mp4");
    if (change === "range") expect(saved.clips[0].end).toBe(2.5);
    if (change === "appearance")
      expect(saved.clips[0].appearance?.aspect).toBe("1:1");
    await start(page, 1);
    await complete(page, 1);
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Apply to this clip" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Discard", exact: true }).click();
  });
}
