import { mkdir, copyFile } from "node:fs/promises";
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
await prepareFaceFramingAssets();
