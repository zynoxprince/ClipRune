#!/usr/bin/env node
// Real on-device face worker → proposal → editor → Undo/Redo verification.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { chromium } = createRequire(path.join(root, "package.json"))(
  "@playwright/test",
);
const allowed = new Set(["source", "url", "start", "end", "aspect", "output"]);
const args = Object.fromEntries(
  process.argv.slice(2).map((argument) => {
    const match = /^--([^=]+)=(.*)$/.exec(argument);
    if (!match || !allowed.has(match[1]))
      throw new Error(
        `Unknown argument: ${argument}. Use --source, --url, --start, --end, --aspect, --output.`,
      );
    return [match[1], match[2]];
  }),
);
assert(
  args.source,
  "Supply --source=/absolute/path/to/a-video-with-faces.mp4.",
);
const source = path.resolve(args.source);
const baseURL = new URL(args.url ?? "http://localhost:3000");
const aspect = args.aspect ?? "9:16";
const labels = {
  "9:16": "9:16 Reels / Shorts",
  "1:1": "1:1 Square",
  "16:9": "16:9 YouTube",
  "4:5": "4:5 Portrait",
};
assert(
  Object.hasOwn(labels, aspect),
  "Choose --aspect=9:16, 1:1, 16:9 or 4:5.",
);
const bytes = (await stat(source)).size;
assert(bytes > 0 && bytes <= 100 * 1024 * 1024, "Use a source up to 100 MiB.");
const metadata = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,width,height:format=duration",
      "-of",
      "json",
      source,
    ],
    { encoding: "utf8", timeout: 30_000 },
  ),
);
const duration = Number(metadata.format.duration);
const start = Number(args.start ?? 0),
  end = Number(args.end ?? Math.min(8, duration));
assert(
  Number.isFinite(start) &&
    Number.isFinite(end) &&
    start >= 0 &&
    end > start &&
    end <= duration &&
    end - start <= 90,
  "Choose a valid interval of up to 90 seconds.",
);
const output = path.resolve(
  args.output ??
    path.join(
      root,
      "benchmark-results",
      `face-${new Date().toISOString().replaceAll(":", "-")}`,
    ),
);
await mkdir(output, { recursive: true });
const hash = createHash("sha256");
for await (const chunk of createReadStream(source)) hash.update(chunk);
const report = {
  timestamp: new Date().toISOString(),
  source: { path: source, bytes, sha256: hash.digest("hex"), metadata },
  baseURL: baseURL.href,
  start,
  end,
  aspect,
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  workingTree: execFileSync("git", ["status", "--short"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  externalRequests: [],
  assets: [],
  pageErrors: [],
  passed: false,
};
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(30_000);
page.on("pageerror", (error) => report.pageErrors.push(error.message));
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (
    ["http:", "https:"].includes(url.protocol) &&
    url.origin !== baseURL.origin
  ) {
    report.externalRequests.push(`${url.origin}${url.pathname}`);
    return route.abort();
  }
  if (url.pathname.startsWith("/face-framing/"))
    report.assets.push(url.pathname);
  return route.continue();
});
await page.addInitScript(() => {
  const NativeWorker = window.Worker;
  window.__faceVerification = {
    requests: [],
    messages: [],
    dropped: 0,
    terminations: 0,
  };
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      if (options?.name !== "openclip-face-framing") return;
      const state = window.__faceVerification;
      this.addEventListener("message", ({ data }) => {
        if (state.messages.length < 256) state.messages.push(data);
        else state.dropped++;
      });
      const post = this.postMessage.bind(this);
      this.postMessage = (message, ...rest) => {
        state.requests.push({
          type: message.type,
          jobId: message.jobId,
          start: message.input?.start,
          end: message.input?.end,
          sourceBytes: message.input?.sourceBlob?.size,
        });
        return post(message, ...rest);
      };
      const terminate = this.terminate.bind(this);
      this.terminate = () => {
        state.terminations++;
        terminate();
      };
    }
  };
});

async function savedProject() {
  return page.evaluate(async () => {
    const id = new URL(location.href).searchParams.get("project");
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open("openclip-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database
          .transaction("metadata")
          .objectStore("metadata")
          .get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      database.close();
    }
  });
}

const started = performance.now();
try {
  await page.goto(baseURL.href);
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(source);
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page
    .getByRole("button", { name: "Create a clip manually", exact: true })
    .click();
  await page.getByLabel("Clip end seconds", { exact: true }).fill(String(end));
  await page
    .getByLabel("Clip start seconds", { exact: true })
    .fill(String(start));
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  await page.getByRole("button", { name: "This clip", exact: true }).click();
  await page.getByRole("button", { name: labels[aspect], exact: true }).click();
  await page.getByText("Saved on this device", { exact: true }).waitFor();
  const before = await savedProject();
  const editorTime = await page
    .locator(".source-video")
    .evaluate((video) => video.currentTime);
  await page
    .getByRole("button", { name: "Suggest face framing", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      window.__faceVerification.messages.some(
        (message) => message.type === "complete" || message.type === "error",
      ),
    null,
    { timeout: 180_000 },
  );
  report.worker = await page.evaluate(() => window.__faceVerification);
  const failure = report.worker.messages.find(
    (message) => message.type === "error",
  );
  const complete = report.worker.messages.filter(
    (message) => message.type === "complete",
  );
  assert.equal(
    complete.length,
    1,
    failure?.message ?? "Expected one framing result.",
  );
  assert.equal(report.worker.dropped, 0);
  assert.equal(report.worker.terminations, 1);
  assert.equal(report.worker.requests.length, 1);
  assert(
    report.worker.messages.every(
      (message) => message.jobId === report.worker.requests[0].jobId,
    ),
    "Worker responses changed job IDs.",
  );
  const result = complete[0].result;
  assert.equal(
    result.status,
    "proposal",
    "No usable faces were detected in the supplied source.",
  );
  assert(result.points.length >= 2 && result.points.length <= 181);
  assert.equal(result.points[0].time, start);
  assert.equal(result.points.at(-1).time, end);
  assert.equal(result.model, "blazeface-short-range-f16-v1");
  assert.equal(result.runtime, "mediapipe-tasks-vision-0.10.35");
  assert.deepEqual(
    (await savedProject()).clips,
    before.clips,
    "Analysis changed the project before Apply.",
  );
  assert.equal(
    await page.locator(".source-video").evaluate((video) => video.currentTime),
    editorTime,
    "Analysis moved the editor playhead.",
  );
  await page.screenshot({
    path: path.join(output, "proposal.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Apply to this clip", exact: true })
    .click();
  await page.getByText("Saved on this device", { exact: true }).waitFor();
  const applied = await savedProject();
  assert.deepEqual(applied.clips[0].appearance.cropKeyframes, result.points);
  assert.deepEqual(
    applied.cropKeyframes,
    before.cropKeyframes,
    "Apply changed global focus points.",
  );
  assert.deepEqual(applied.cues, before.cues, "Apply changed captions.");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Saved on this device", { exact: true }).waitFor();
  assert.deepEqual(
    (await savedProject()).clips,
    before.clips,
    "Undo did not restore previous framing.",
  );
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByText("Saved on this device", { exact: true }).waitFor();
  assert.deepEqual(
    (await savedProject()).clips[0].appearance.cropKeyframes,
    result.points,
  );
  await page.screenshot({
    path: path.join(output, "applied.png"),
    fullPage: true,
  });
  assert(
    report.assets.some((url) => url.endsWith(".tflite")),
    "No self-hosted face model was requested.",
  );
  assert.deepEqual(
    report.externalRequests,
    [],
    "The app attempted an external request.",
  );
  assert.deepEqual(report.pageErrors, [], "The browser reported page errors.");
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  report.worker ??= await page
    .evaluate(() => window.__faceVerification)
    .catch(() => null);
  await page
    .screenshot({ path: path.join(output, "failure.png"), fullPage: true })
    .catch(() => {});
  process.exitCode = 1;
} finally {
  report.elapsedSeconds = (performance.now() - started) / 1000;
  report.browser = browser.version();
  try {
    await writeFile(
      path.join(output, "report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    );
  } finally {
    try {
      await context.close();
    } finally {
      await browser.close();
    }
  }
  console.log(
    JSON.stringify(
      {
        passed: report.passed,
        error: report.error,
        elapsedSeconds: report.elapsedSeconds,
        output,
      },
      null,
      2,
    ),
  );
}
