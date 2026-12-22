import { copyFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { prepareFaceFramingAssets } from "./prepare-face-assets.mjs";
const root = process.cwd();
await mkdir(path.join(root, "public/ffmpeg"), { recursive: true });
for (const file of ["ffmpeg-core.js", "ffmpeg-core.wasm"])
  await copyFile(
    path.join(root, "node_modules/@ffmpeg/core/dist/umd", file),
    path.join(root, "public/ffmpeg", file),
  );
console.log("Prepared self-hosted FFmpeg browser assets.");
await prepareSpeechEngine();
await prepareFaceFramingAssets();

/** The part of the ONNX Runtime that src/lib/speech-engine.ts asks for. */
async function prepareSpeechEngine() {
  const source = path.join(root, "node_modules/onnxruntime-web");
  const { version } = JSON.parse(
    await readFile(path.join(source, "package.json"), "utf8"),
  );
  const folder = path.join(root, "public/speech-engine");
  await mkdir(path.join(folder, version), { recursive: true });
  for (const file of [
    "ort-wasm-simd-threaded.mjs",
    "ort-wasm-simd-threaded.wasm",
  ])
    await copyFile(
      path.join(source, "dist", file),
      path.join(folder, version, file),
    );
  for (const other of await readdir(folder))
    if (other !== version)
      await rm(path.join(folder, other), { recursive: true, force: true });
  console.log(`Prepared the self-hosted speech engine (${version}).`);
}
