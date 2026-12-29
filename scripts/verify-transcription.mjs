#!/usr/bin/env node
// Real browser speech verification against a running ClipRune instance.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const repository = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(path.join(repository, "package.json"));
const { chromium } = require("@playwright/test");
/** Where each model on the device comes from, and a language to try it in. */
const MODELS = {
  cohere: ["ryusei-46/cohere-transcribe-2-nano-ONNX", "english"],
  indic: ["Soothsayer-CK/indicconformer", "hindi"],
  gigaam: ["istupakov/gigaam-v4-onnx", "russian"],
  base: ["onnx-community/whisper-base", "english"],
  tiny: ["onnx-community/whisper-tiny", "english"],
};
const allowed = new Set([
  "source",
  "url",
  "output",
  "model-cache",
  "model",
  "language",
  "expect-text",
  "expect-empty",
  "min-windows",
  "require-native",
  "timeout-seconds",
]);
const args = Object.fromEntries(
  process.argv.slice(2).map((argument) => {
    const match = /^--([^=]+)=(.*)$/.exec(argument);
    if (!match || !allowed.has(match[1]))
      throw new Error(
        `Unknown argument: ${argument}. Use --source=path and optional --url, --output, --model, --language, --model-cache, --expect-text, --expect-empty, --min-windows, --require-native, --timeout-seconds.`,
      );
    return [match[1], match[2]];
  }),
);
if (!args.source)
  throw new Error(
    "Supply --source=/path/to/a/video-with-speech.mp4. This script does not start a server or provide a recording.",
  );
const source = path.resolve(args.source);
const baseURL = new URL(args.url ?? "http://localhost:3000").href;
const output = path.resolve(
  args.output ??
    path.join(
      repository,
      "benchmark-results",
      `speech-${new Date().toISOString().replaceAll(":", "-")}`,
    ),
);
const cache = args["model-cache"]
  ? path.resolve(args["model-cache"])
  : undefined;
const minWindows = Number(args["min-windows"] ?? 1);
const timeoutSeconds = Number(args["timeout-seconds"] ?? 300);
if (!Number.isInteger(minWindows) || minWindows < 1 || minWindows > 60)
  throw new Error("--min-windows must be between 1 and 60.");
if (
  !Number.isInteger(timeoutSeconds) ||
  timeoutSeconds < 10 ||
  timeoutSeconds > 1800
)
  throw new Error("--timeout-seconds must be between 10 and 1800.");
if (
  args["require-native"] !== undefined &&
  !["true", "false"].includes(args["require-native"])
)
  throw new Error("--require-native must be true or false.");
const nativeRequired = args["require-native"] === "true";
if (
  args["expect-empty"] !== undefined &&
  !["true", "false"].includes(args["expect-empty"])
)
  throw new Error("--expect-empty must be true or false.");
const expectEmpty = args["expect-empty"] === "true";
if (expectEmpty && args["expect-text"])
  throw new Error("--expect-empty=true cannot be combined with --expect-text.");
const model = args.model ?? "cohere";
assert(
  Object.hasOwn(MODELS, model),
  `--model must be one of ${Object.keys(MODELS).join(", ")}.`,
);
const [modelRepository, usualLanguage] = MODELS[model];
const language = args.language ?? usualLanguage;
const isWhisper = modelRepository.includes("whisper");
if (cache) {
  assert(isWhisper, "--model-cache only works with Whisper.");
  const config = JSON.parse(
    await readFile(path.join(cache, "config.json"), "utf8"),
  );
  const expected = model === "tiny" ? [384, 4, 4] : [512, 6, 6];
  assert.deepEqual(
    [config.d_model, config.encoder_layers, config.decoder_layers],
    expected,
    "The cached configuration does not match the selected speech model.",
  );
}
const bytes = (await stat(source)).size;
assert(bytes > 0 && bytes <= 100 * 1024 * 1024, "Use a source up to 100 MiB.");
const metadata = JSON.parse(
  execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,sample_rate,channels,duration:format=duration,size",
      "-of",
      "json",
      source,
    ],
    { encoding: "utf8", timeout: 30_000 },
  ),
);
assert(
  metadata.streams.some((stream) => stream.codec_type === "audio"),
  "The source needs audio.",
);
assert(
  metadata.streams.some((stream) => stream.codec_type === "video"),
  "The source needs video.",
);
assert(
  Number(metadata.format.duration) > 0 &&
    Number(metadata.format.duration) <= 1200,
  "Use a source no longer than 20 minutes.",
);
const hash = createHash("sha256");
for await (const chunk of createReadStream(source)) hash.update(chunk);
await mkdir(output, { recursive: true });
const report = {
  timestamp: new Date().toISOString(),
  baseURL,
  source: { path: source, bytes, sha256: hash.digest("hex"), metadata },
  modelCache: cache ?? null,
  cacheAssets: {},
  model,
  language,
  requireNative: nativeRequired,
  expectEmpty,
  minWindows,
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  }).trim(),
  workingTree: execFileSync("git", ["status", "--short"], {
    cwd: repository,
    encoding: "utf8",
  }).trim(),
  modelRequests: [],
  pageErrors: [],
  passed: false,
};
const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(30_000);
page.on("pageerror", (error) => report.pageErrors.push(error.message));
const modelPrefix = `https://huggingface.co/${modelRepository}/resolve/`;
page.on("request", (request) => {
  if (new URL(request.url()).hostname === "huggingface.co")
    report.modelRequests.push({
      path: new URL(request.url()).pathname,
      method: request.method(),
    });
});
if (cache) {
  const names = new Set([
    "config.json",
    "tokenizer_config.json",
    "tokenizer.json",
    "preprocessor_config.json",
    "generation_config.json",
    "onnx/encoder_model_quantized.onnx",
    "onnx/decoder_model_merged_quantized.onnx",
  ]);
  await context.route("https://huggingface.co/**", async (route) => {
    if (!route.request().url().startsWith(modelPrefix)) return route.abort();
    const resource = decodeURIComponent(
      new URL(route.request().url()).pathname,
    ).split("/resolve/")[1];
    const match = /^([a-f0-9]{40})\/(.+)$/.exec(resource ?? "");
    const relative = match?.[2];
    if (!names.has(relative)) return route.abort();
    const headers = {
      "access-control-allow-origin": "*",
      "cross-origin-resource-policy": "cross-origin",
    };
    try {
      const body = await readFile(path.join(cache, relative));
      report.cacheAssets[relative] = {
        bytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      };
      await route.fulfill({
        status: 200,
        body,
        headers,
        contentType: relative.endsWith(".json")
          ? "application/json"
          : "application/octet-stream",
      });
    } catch {
      await route.fulfill({
        status: 404,
        body: "Model cache file missing.",
        headers,
      });
    }
  });
}
await page.addInitScript(() => {
  const NativeWorker = window.Worker;
  window.__speechVerification = {
    requests: [],
    messages: [],
    droppedMessages: 0,
  };
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      if (options?.name !== "cliprune-transcription") return;
      const state = window.__speechVerification;
      this.addEventListener("message", ({ data }) => {
        if (data.type === "progress") return;
        if (state.messages.length < 2000) state.messages.push(data);
        else state.droppedMessages++;
      });
      const post = this.postMessage.bind(this);
      this.postMessage = (message, ...rest) => {
        state.requests.push({
          type: message.type,
          jobId: message.jobId,
          duration: message.duration,
          model: message.model,
          audioFrames: message.audio?.length,
        });
        return post(message, ...rest);
      };
    }
  };
});
const started = performance.now();
try {
  await page.goto(baseURL);
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Upload video", { exact: true }).setInputFiles(source);
  await page.getByLabel("Project name", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Add transcript", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Transcribe audio" }).click();
  await page
    .getByLabel("Spoken language", { exact: true })
    .selectOption(language);
  await page.getByLabel("Speech model", { exact: true }).selectOption(model);
  await page
    .getByRole("button", { name: "Download model & transcribe" })
    .click();
  await page.waitForFunction(
    () =>
      window.__speechVerification.messages.some(
        (message) => message.type === "complete" || message.type === "error",
      ),
    null,
    { timeout: timeoutSeconds * 1000 },
  );
  const state = await page.evaluate(() => window.__speechVerification);
  report.worker = state;
  assert.equal(
    state.droppedMessages,
    0,
    "Worker diagnostics exceeded their bound.",
  );
  const completed = state.messages.filter(
    (message) => message.type === "complete",
  );
  const failure = state.messages.find((message) => message.type === "error");
  assert.equal(
    completed.length,
    1,
    failure?.message ?? "Expected one completed transcription.",
  );
  const sourceRequest = state.requests.find(
    (request) => request.type === "transcribe-source",
  );
  assert(sourceRequest, "The source request was not observed.");
  assert.equal(
    sourceRequest.model,
    model,
    "The selected speech model changed.",
  );
  assert(
    state.requests.every((request) => request.model === model),
    "Worker fallback changed the selected model.",
  );
  assert(
    report.modelRequests.length > 0,
    "No model asset requests were observed.",
  );
  // Hugging Face sends requests for small files on to a cache of its own.
  const addresses = [
    `/${modelRepository}/resolve/`,
    `/api/resolve-cache/models/${modelRepository}/`,
  ];
  const paths = report.modelRequests.map(({ path }) => ({
    path,
    address: addresses.find((address) => path.startsWith(address)),
  }));
  assert(
    paths.every(({ address }) => address),
    "A model request used an unexpected repository or discovery endpoint.",
  );
  const revisions = paths.map(
    ({ path, address }) =>
      /^([a-f0-9]{40})\//.exec(path.slice(address.length))?.[1],
  );
  assert(
    revisions.every(Boolean),
    "A model request used an unpinned revision.",
  );
  assert.equal(new Set(revisions).size, 1, "Model requests changed revisions.");
  report.modelRevision = revisions[0];
  assert(
    state.messages.every((message) => message.jobId === sourceRequest.jobId),
    "Worker responses changed job IDs.",
  );
  const fallback = state.messages.some(
    (message) => message.type === "needs-audio",
  );
  report.usedCompatibilityAudio = fallback;
  if (nativeRequired) {
    assert.equal(
      fallback,
      false,
      "Native decoding was required but the worker requested compatibility audio.",
    );
    assert(
      !state.requests.some((request) => request.type === "transcribe-audio"),
      "Full PCM was transferred from the main thread.",
    );
    const waveforms = state.messages.filter(
      (message) => message.type === "waveform",
    );
    assert.equal(
      waveforms.length,
      1,
      "Native speech must publish one final waveform.",
    );
    assert(
      state.messages.indexOf(waveforms[0]) <
        state.messages.indexOf(completed[0]),
      "The waveform must precede completion.",
    );
    assert.equal(
      waveforms[0].waveform.duration,
      Math.round(sourceRequest.duration * 16000) / 16000,
    );
    assert(
      waveforms[0].waveform.peaks.length > 0 &&
        waveforms[0].waveform.peaks.length <= 4096,
    );
  }
  // Whisper counts its windows. All others tell their words after each one.
  const windows = new Set(
    state.messages
      .filter(({ type }) => type === (isWhisper ? "status" : "partial"))
      .map((message, index) =>
        isWhisper ? /window (\d+) of/.exec(message.message)?.[1] : index + 1,
      )
      .filter(Boolean),
  );
  assert(
    windows.size >= minWindows,
    `Observed ${windows.size} processing windows; expected at least ${minWindows}.`,
  );
  const text = completed[0].output.text;
  if (expectEmpty) {
    assert.equal(text, "", "Expected no recognized speech.");
    assert.deepEqual(
      completed[0].output.chunks,
      [],
      "The worker generated segments for the expected-empty recording.",
    );
    await page
      .getByText("No speech detected. Try importing a transcript.", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("button", { name: "Download model & transcribe" })
      .waitFor();
    assert(
      await page
        .getByRole("button", { name: "Download model & transcribe" })
        .isEnabled(),
      "The completed empty job left transcription busy.",
    );
  } else {
    assert(text.trim(), "No speech was recognized in the supplied recording.");
    await page.getByLabel("Caption 1", { exact: true }).waitFor();
  }
  if (args["expect-text"])
    assert(
      text.toLowerCase().includes(args["expect-text"].toLowerCase()),
      "The expected speech text was not found.",
    );
  report.visibleCaptions = await page
    .getByLabel(/^Caption \d+$/)
    .evaluateAll((nodes) => nodes.map((node) => node.value));
  if (expectEmpty)
    assert.equal(
      report.visibleCaptions.length,
      0,
      "The editor inserted captions for the expected-empty recording.",
    );
  else
    assert(
      report.visibleCaptions.length > 0,
      "The editor did not apply generated captions.",
    );
  assert.deepEqual(report.pageErrors, [], "The browser reported page errors.");
  await page.screenshot({
    path: path.join(output, "result.png"),
    fullPage: true,
  });
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  report.worker ??= await page
    .evaluate(() => window.__speechVerification)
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
