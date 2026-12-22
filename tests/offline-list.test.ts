import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OfflineFile, OfflineFiles } from "@/lib/offline-store";
import { listOfflineFiles } from "../scripts/list-offline-files.mjs";

let projectDir: string;
beforeEach(async () => {
  projectDir = await mkdtemp(path.join(tmpdir(), "cliprune-list-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => rm(projectDir, { recursive: true }));

async function list(files: string[]): Promise<OfflineFiles> {
  for (const file of files) {
    const place = path.join(projectDir, file);
    await mkdir(path.dirname(place), { recursive: true });
    await writeFile(place, `content of ${path.basename(file)}`);
  }
  const distDir = path.join(projectDir, ".next");
  await listOfflineFiles({ projectDir, distDir });
  const written = path.join(projectDir, "public/offline-files.json");
  return JSON.parse(await readFile(written, "utf8"));
}
const urls = (files: OfflineFile[]) => files.map(({ url }) => url);
const BUILD = [
  ".next/static/chunks/a.js",
  ".next/static/chunks/a.js.map",
  ".next/static/chunks/style.css",
  ".next/static/media/font.woff2",
  ".next/static/media/font.woff",
  ".next/static/build/_buildManifest.js",
  ".next/static/build/_ssgManifest.js",
  ".next/static/service-worker/sw.js",
  "public/icon.svg",
  "public/icon-192.png",
  "public/robots.txt",
  "public/ffmpeg/0.1/core.js",
  "public/ffmpeg/0.1/core.wasm",
  "public/face-framing/v2/engine.js",
  "public/face-framing/v2/engine_module_internal.js",
  "public/speech-engine/1.0/engine.wasm",
];

it("lists what the studio and its tools load, and nothing else", async () => {
  const { app, tools } = await list(BUILD);
  expect(urls(app)).toEqual([
    "/_next/static/chunks/a.js",
    "/_next/static/chunks/style.css",
    "/_next/static/media/font.woff2",
    "/icon-192.png",
    "/icon.svg",
  ]);
  expect(urls(tools.mp4)).toEqual([
    "/ffmpeg/0.1/core.js",
    "/ffmpeg/0.1/core.wasm",
  ]);
  expect(urls(tools.faces)).toEqual(["/face-framing/v2/engine.js"]);
  expect(urls(tools.speech)).toEqual(["/speech-engine/1.0/engine.wasm"]);
  expect(app[0].bytes).toBe("content of a.js".length);
});

it("tells versions and contents apart", async () => {
  const first = await list(BUILD);
  const again = await list(BUILD);
  expect(again.version).not.toBe(first.version);
  expect(again.app).toEqual(first.app);
  expect(new Set(first.app.map(({ hash }) => hash)).size).toBe(5);
  await writeFile(path.join(projectDir, "public/icon.svg"), "another one");
  const changed = (await list([])).app.at(-1);
  expect(changed?.url).toBe("/icon.svg");
  expect(changed?.hash).not.toBe(first.app.at(-1)?.hash);
});
