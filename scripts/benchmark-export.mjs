#!/usr/bin/env node
// Local UI benchmark only. It does not start a server or alter application code.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(path.join(repository, "package.json"));
const { chromium } = require("@playwright/test");
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) throw new Error(`Use --name=value arguments; received ${arg}`);
    return [match[1], match[2]];
  }),
);
const source = path.resolve(
  args.source ?? path.join(repository, "e2e/fixtures/three-tone-video.mp4"),
);
const baseURL = args.url ?? "http://localhost:3000";
const start = Number(args.start ?? 2);
const duration = Number(args.duration ?? 6);
const pairs = Number(args.pairs ?? 1);
const firstEngine = args.first ?? "hybrid";
const output = path.resolve(
  args.output ??
    path.join(
      repository,
      "benchmark-results",
      new Date().toISOString().replaceAll(":", "-"),
    ),
);
if (
  !Number.isFinite(start) ||
  start < 0 ||
  !Number.isFinite(duration) ||
  duration <= 0 ||
  duration > 30
)
  throw new Error(
    "Use a nonnegative start and a duration between 0 and 30 seconds.",
  );
if (!Number.isInteger(pairs) || pairs < 1 || pairs > 5)
  throw new Error("Use an integer --pairs between 1 and 5.");
if (!["hybrid", "compatibility"].includes(firstEngine))
  throw new Error("--first must be hybrid or compatibility.");
if (statSync(source).size > 100 * 1024 * 1024)
  throw new Error("Keep this small controlled benchmark source below 100 MiB.");

function probe(file, countFrames = true) {
  return JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        ...(countFrames ? ["-count_frames"] : []),
        "-show_entries",
        "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,nb_read_frames,start_time,duration:format=start_time,duration,size",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8", timeout: 30_000 },
    ),
  );
}

const sourceMetadata = probe(source, false);
if (
  !sourceMetadata.streams.some((stream) => stream.codec_type === "audio") ||
  !sourceMetadata.streams.some((stream) => stream.codec_type === "video")
)
  throw new Error("The fixed source must contain both audio and video.");
if (start + duration > Number(sourceMetadata.format.duration))
  throw new Error("The benchmark trim exceeds the source duration.");
mkdirSync(output, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  environment: {
    baseURL,
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    node: process.version,
    cpu: os.cpus()[0]?.model,
    logicalCpus: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repository,
      encoding: "utf8",
    }).trim(),
    workingTree: execFileSync("git", ["status", "--short"], {
      cwd: repository,
      encoding: "utf8",
    }).trim(),
  },
  source: {
    path: source,
    sha256: createHash("sha256").update(readFileSync(source)).digest("hex"),
    metadata: sourceMetadata,
  },
  configuration: {
    start,
    end: start + duration,
    duration,
    resolution: 720,
    aspect: "9:16",
    format: "mp4",
    pairs,
  },
  interpretation: [
    "Time is wall-clock from the export-button click request to the browser download event, excluding project import, saving the downloaded file, and verification.",
    "Each engine pair uses a new Chromium process/context; first-use means its first export. Warm means a second export in that same page. OS/server caches are not reset.",
    "Hybrid has native AAC forced unavailable and MediaRecorder removed. Compatibility uses the explicit UI method and the browser's actual recording codecs.",
    "Both methods use the same uploaded source, trim, default visual settings, portrait 720p, and MP4. No transcript or captions are added.",
    "The default source is generated synthetic test media. Results do not establish real-world performance or a general speed guarantee.",
    "Frame/duration validity is recorded separately from timing. Compatibility targets 30fps with a 5% frame-count tolerance; hybrid requires the exact expected frame count.",
  ],
  runs: [],
};
const saveReport = () =>
  writeFileSync(
    path.join(output, "results.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
saveReport();

function validate(file, engine, telemetry) {
  const metadata = probe(file);
  const video = metadata.streams.find(
    (stream) => stream.codec_type === "video",
  );
  const audio = metadata.streams.find(
    (stream) => stream.codec_type === "audio",
  );
  const frames = Number(video?.nb_read_frames);
  const expectedFrames = Math.round(duration * 30);
  const tolerance =
    engine === "hybrid" ? 0 : Math.max(3, Math.ceil(expectedFrames * 0.05));
  const checks = {
    twoStreams: metadata.streams.length === 2,
    h264: video?.codec_name === "h264",
    aac: audio?.codec_name === "aac",
    dimensions: video?.width === 720 && video?.height === 1280,
    duration:
      Math.abs(Number(metadata.format.duration) - duration) <=
      (engine === "hybrid" ? 0.08 : 0.25),
    frameCount:
      Number.isFinite(frames) && Math.abs(frames - expectedFrames) <= tolerance,
    nativeCadence: engine !== "hybrid" || video?.r_frame_rate === "30/1",
    intendedEngine:
      engine === "hybrid"
        ? telemetry.recorderStarts === 0 &&
          telemetry.commands.length === 1 &&
          telemetry.commands[0].some(
            (arg, index, command) =>
              arg === "-c:v" && command[index + 1] === "copy",
          ) &&
          telemetry.commands[0].includes("0:v:0") &&
          telemetry.commands[0].includes("0:a:0")
        : telemetry.recorderStarts === 1,
  };
  return {
    metadata,
    checks,
    valid: Object.values(checks).every(Boolean),
    expectedFrames,
    frameTolerance: tolerance,
  };
}

for (let pair = 1; pair <= pairs; pair++) {
  const engines =
    firstEngine === "hybrid"
      ? ["hybrid", "compatibility"]
      : ["compatibility", "hybrid"];
  if (pair % 2 === 0) engines.reverse();
  for (const engine of engines) {
    const browser = await chromium.launch({ headless: true });
    report.environment.chromium = browser.version();
    let context;
    let page;
    let currentPhase;
    let actualTrim;
    const requestFailures = [];
    const pageErrors = [];
    try {
      context = await browser.newContext({
        viewport: { width: 1280, height: 960 },
        acceptDownloads: true,
      });
      // Keep API/network evidence without collecting screenshots or DOM snapshots
      // on every progress update. Persist the trace only if a run throws.
      await context.tracing.start({
        screenshots: false,
        snapshots: false,
        sources: false,
      });
      context.on("requestfailed", (request) =>
        requestFailures.push({
          url: request.url(),
          failure: request.failure(),
        }),
      );
      await context.addInitScript(
        ({ engine }) => {
          window.exportBenchmark = {
            commands: [],
            recorderStarts: 0,
            errors: [],
          };
          const supported = AudioEncoder.isConfigSupported.bind(AudioEncoder);
          AudioEncoder.isConfigSupported = (config) =>
            config.codec.startsWith("mp4a") || config.codec === "aac"
              ? Promise.resolve({ supported: false, config })
              : supported(config);
          const Recorder = window.MediaRecorder;
          window.exportBenchmark.recordingTypes = [
            "video/mp4;codecs=avc1.424028,mp4a.40.2",
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8,opus",
          ].map((mime) => ({
            mime,
            supported: Recorder?.isTypeSupported(mime) ?? false,
          }));
          if (engine === "hybrid") {
            Object.defineProperty(window, "MediaRecorder", {
              configurable: true,
              value: undefined,
            });
          } else {
            window.MediaRecorder = new Proxy(Recorder, {
              construct(target, values) {
                window.exportBenchmark.recorderStarts++;
                return Reflect.construct(target, values);
              },
            });
          }
          const original = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...rest) {
            if (message?.type === "EXEC" && Array.isArray(message.data?.args))
              window.exportBenchmark.commands.push([...message.data.args]);
            return Reflect.apply(original, this, [message, ...rest]);
          };
        },
        { engine },
      );
      page = await context.newPage();
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.setDefaultTimeout(20_000);
      await page.goto(baseURL);
      await page
        .getByRole("button", { name: "Import a video", exact: true })
        .click();
      await page
        .getByLabel("Upload video", { exact: true })
        .setInputFiles(source);
      await page.getByRole("button", { name: "Clips 0", exact: true }).click();
      await page
        .getByRole("button", { name: "Create a clip manually" })
        .click();
      // Set the end first so any requested trim remains valid throughout editing.
      await page.getByLabel("Clip end seconds").fill(String(start + duration));
      await page.getByLabel("Clip start seconds").fill(String(start));
      actualTrim = {
        start: Number(await page.getByLabel("Clip start seconds").inputValue()),
        end: Number(await page.getByLabel("Clip end seconds").inputValue()),
      };
      if (actualTrim.start !== start || actualTrim.end !== start + duration)
        throw new Error(
          `Requested trim did not persist: ${JSON.stringify(actualTrim)}`,
        );
      await page
        .getByRole("button", { name: "Export clip", exact: true })
        .click();
      await page
        .getByLabel("Video format", { exact: true })
        .selectOption("mp4");
      await page
        .locator("summary", { hasText: "If something looks wrong" })
        .click();
      await page
        .getByLabel("Export method", { exact: true })
        .selectOption(engine === "hybrid" ? "auto" : "capture");
      await page.getByLabel("Resolution", { exact: true }).selectOption("720");
      for (const phase of ["first-use", "warm"]) {
        currentPhase = phase;
        await page.evaluate(() => {
          window.exportBenchmark.commands = [];
          window.exportBenchmark.recorderStarts = 0;
        });
        const file = path.join(output, `pair-${pair}-${engine}-${phase}.mp4`);
        let downloadTime;
        const pending = page
          .waitForEvent("download", { timeout: 120_000 })
          .then((download) => {
            downloadTime = performance.now();
            return download;
          });
        const begun = performance.now();
        await page
          .getByRole("button", {
            name: phase === "first-use" ? "Export video" : "Export again",
            exact: true,
          })
          .click();
        const download = await pending;
        const elapsedMs = downloadTime - begun;
        await download.saveAs(file);
        await page
          .getByRole("button", { name: "Export again", exact: true })
          .waitFor();
        const telemetry = await page.evaluate(() => window.exportBenchmark);
        const verification = validate(file, engine, telemetry);
        const run = {
          pair,
          engine,
          phase,
          elapsedMs,
          file,
          bytes: statSync(file).size,
          actualTrim,
          telemetry,
          pageErrors: [...pageErrors],
          requestFailures: [...requestFailures],
          ...verification,
        };
        report.runs.push(run);
        saveReport();
        console.log(
          JSON.stringify({
            pair,
            engine,
            phase,
            elapsedMs: Math.round(elapsedMs),
            frames: verification.metadata.streams.find(
              (s) => s.codec_type === "video",
            )?.nb_read_frames,
            duration: verification.metadata.format.duration,
            valid: verification.valid,
            failedChecks: Object.entries(verification.checks)
              .filter(([, pass]) => !pass)
              .map(([name]) => name),
          }),
        );
      }
      await context.tracing.stop();
    } catch (error) {
      const prefix = path.join(
        output,
        `pair-${pair}-${engine}-${currentPhase ?? "setup"}-failure`,
      );
      const diagnostic = {
        actualTrim,
        pageErrors,
        requestFailures,
        page: await page
          ?.evaluate(() => ({
            url: location.href,
            body: document.body.innerText,
            telemetry: window.exportBenchmark,
          }))
          .catch(() => null),
      };
      writeFileSync(
        `${prefix}.json`,
        `${JSON.stringify(diagnostic, null, 2)}\n`,
      );
      await page
        ?.screenshot({ path: `${prefix}.png`, fullPage: true, timeout: 5_000 })
        .catch(() => {});
      await context?.tracing
        .stop({ path: `${prefix}-trace.zip` })
        .catch(() => {});
      report.runs.push({
        pair,
        engine,
        phase: currentPhase,
        error: error instanceof Error ? error.message : String(error),
        diagnostics: `${prefix}.json`,
        valid: false,
      });
      saveReport();
      throw error;
    } finally {
      await browser.close();
    }
  }
}
saveReport();
console.log(`Report and MP4 outputs: ${output}`);
if (report.runs.some((run) => !run.valid)) process.exitCode = 1;
