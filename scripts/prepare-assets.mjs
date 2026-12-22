import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { prepareFaceFramingAssets } from "./prepare-face-assets.mjs";
const root = process.cwd();
// What src/lib/transcode.ts asks for.
await prepareTool("ffmpeg", "@ffmpeg/core", "dist/umd", [
  "ffmpeg-core.js",
  "ffmpeg-core.wasm",
]);
// The part of the ONNX Runtime that src/lib/speech-engine.ts asks for.
await prepareTool("speech-engine", "onnxruntime-web", "dist", [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
]);
await prepareFaceFramingAssets();

/**
 * Copies files of a package to where the app serves them itself. The version
 * is a part of their address, because browsers keep them.
 */
async function prepareTool(name, packageName, place, files) {
  const source = path.join(root, "node_modules", packageName);
  const { version } = JSON.parse(
    await readFile(path.join(source, "package.json"), "utf8"),
  );
  const folder = path.join(root, "public", name);
  await mkdir(path.join(folder, version), { recursive: true });
  for (const file of files)
    await copyFile(
      path.join(source, place, file),
      path.join(folder, version, file),
    );
  for (const other of await readdir(folder))
    if (other !== version)
      await rm(path.join(folder, other), { recursive: true, force: true });
  console.log(`Prepared ${packageName} ${version} for browsers.`);
}
