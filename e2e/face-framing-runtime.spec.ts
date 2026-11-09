import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "../src/lib/types";
import type {
  FaceFramingResponse,
  FaceFramingResult,
} from "../src/lib/face-framing-protocol";

type FaceRuntimeRecord = {
  stages: string[];
  result?: FaceFramingResult;
  errors: string[];
  terminated: boolean;
};
type FaceRuntimeWindow = Window & { __faceRuntimeWorkers: FaceRuntimeRecord[] };

async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}

test("the real face worker loads a matching local engine and preserves framing when no faces are found", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const origin = new URL(baseURL!).origin;
  const externalRequests: string[] = [];
  const assetResponses: { path: string; status: number }[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // Guard external HTTP traffic without replacing any local model, engine,
  // decoder or worker response. All analysis below runs in the real worker.
  await context.route(/^https?:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    externalRequests.push(url.href);
    await route.abort("blockedbyclient");
  });
  context.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/face-framing/"))
      assetResponses.push({ path: url.pathname, status: response.status() });
  });
  await page.addInitScript(() => {
    const state = window as unknown as FaceRuntimeWindow;
    state.__faceRuntimeWorkers = [];
    const tracked = new WeakMap<Worker, FaceRuntimeRecord>();
    const NativeWorker = window.Worker;
    // Subclass only to observe native messages and cleanup. No work requests,
    // results or worker implementation are intercepted or synthesized.
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (options?.name !== "cliprune-face-framing") return;
        const record: FaceRuntimeRecord = {
          stages: [],
          errors: [],
          terminated: false,
        };
        tracked.set(this, record);
        state.__faceRuntimeWorkers.push(record);
        this.addEventListener(
          "message",
          (event: MessageEvent<FaceFramingResponse>) => {
            const message = event.data;
            if (message.type === "progress")
              record.stages.push(message.progress.stage);
            if (message.type === "complete") record.result = message.result;
            if (message.type === "error") record.errors.push(message.message);
          },
        );
        this.addEventListener("error", (event) =>
          record.errors.push(event.message),
        );
      }
      override terminate() {
        const record = tracked.get(this);
        if (record) record.terminated = true;
        super.terminate();
      }
    };
  });

  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures/test-video.mp4"));
  await expect(page.getByLabel("Project name")).toHaveValue("test-video");
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.getByLabel("Clip end seconds").fill("3");
  await page.getByLabel("Clip start seconds").fill("1");
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page.getByLabel("Horizontal focus", { exact: true }).fill("25");
  await page
    .getByRole("button", { name: "Add focus point", exact: true })
    .click();
  const before = await backup(page);
  expect(before.clips[0].appearance?.cropKeyframes).toHaveLength(1);
  await page
    .getByRole("button", { name: "Suggest face framing", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Suggest face framing",
    exact: true,
  });
  await expect(dialog.getByRole("status")).toHaveText(
    "No faces detected. Your focus points are unchanged.",
    { timeout: 65_000 },
  );
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Apply to this clip", exact: true }),
  ).toBeDisabled();
  const workers = await page.evaluate(
    () => (window as unknown as FaceRuntimeWindow).__faceRuntimeWorkers,
  );
  expect(workers).toHaveLength(1);
  expect(workers[0].stages).toEqual(
    expect.arrayContaining(["preflight", "loading", "analyzing"]),
  );
  expect(workers[0].result).toMatchObject({
    status: "no-faces",
    points: [],
    sampledFrames: 5,
    detectedFrames: 0,
    missingFaceFrames: 5,
    missingDecodedFrames: 0,
  });
  expect(workers[0].terminated).toBe(true);
  expect(workers[0].errors).toEqual([]);
  const loaded = assetResponses
    .filter((response) => response.status >= 200 && response.status < 300)
    .map((response) => response.path);
  const models = loaded.filter((file) =>
    file.endsWith("/blaze_face_short_range.tflite"),
  );
  expect(models).toHaveLength(1);
  const directory = models[0].slice(0, models[0].lastIndexOf("/"));
  const classic = [
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
  ].every((name) => loaded.includes(`${directory}/${name}`));
  const modulePair = [
    "vision_wasm_module_internal.js",
    "vision_wasm_module_internal.wasm",
  ].every((name) => loaded.includes(`${directory}/${name}`));
  expect(
    classic || modulePair,
    `Loaded face assets: ${JSON.stringify(assetResponses)}`,
  ).toBe(true);
  expect(assetResponses.filter((response) => response.status >= 400)).toEqual(
    [],
  );
  await dialog.getByRole("button", { name: "Discard", exact: true }).click();
  const after = await backup(page);
  expect(after.clips).toEqual(before.clips);
  expect(after.cropKeyframes).toEqual(before.cropKeyframes);
  expect(after.cues).toEqual(before.cues);
  expect(pageErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
