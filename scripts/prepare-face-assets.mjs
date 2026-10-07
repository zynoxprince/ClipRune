import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(
  await readFile(path.join(root, "src/lib/face-framing-assets.json"), "utf8"),
);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const valid = (bytes, asset) =>
  bytes.length === asset.bytes && sha256(bytes) === asset.sha256;

/** Prepare same-origin assets without committing models or WASM to Git. */
export async function prepareFaceFramingAssets() {
  const packageRoot = path.join(root, "node_modules/@mediapipe/tasks-vision");
  const installed = JSON.parse(
    await readFile(path.join(packageRoot, "package.json"), "utf8"),
  );
  if (installed.version !== manifest.version)
    throw new Error("Face framing requires the pinned Tasks Vision version.");
  const destination = path.join(root, "public", manifest.publicPath);
  await mkdir(destination, { recursive: true });
  for (const asset of manifest.assets) {
    const target = path.join(destination, asset.name);
    try {
      if (valid(await readFile(target), asset)) continue;
    } catch {
      /* Prepare absent assets. */
    }
    if (!asset.name.endsWith(".tflite")) {
      const source = path.join(
        packageRoot,
        asset.name.includes("wasm") ? "wasm" : "",
        asset.name,
      );
      if (!valid(await readFile(source), asset))
        throw new Error(`Pinned face runtime integrity failed: ${asset.name}`);
      await copyFile(source, target);
      continue;
    }
    const temporary = `${target}.${process.pid}.tmp`;
    try {
      // Native fetch is portable; curl also honors HTTPS_PROXY in managed cloud
      // shells. No credentials or proxy values are stored or printed.
      try {
        const response = await fetch(manifest.modelUrl, {
          signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok)
          throw new Error(`Model download returned HTTP ${response.status}`);
        await writeFile(
          temporary,
          new Uint8Array(await response.arrayBuffer()),
        );
      } catch {
        await promisify(execFile)(
          "curl",
          [
            "--fail",
            "--location",
            "--silent",
            "--show-error",
            "--retry",
            "2",
            "--connect-timeout",
            "15",
            "--max-time",
            "90",
            "--output",
            temporary,
            manifest.modelUrl,
          ],
          { timeout: 100_000 },
        );
      }
      if (!valid(await readFile(temporary), asset))
        throw new Error("Pinned face model integrity failed.");
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  console.log(
    "Prepared verified, self-hosted face framing assets (Tasks Vision 0.10.35).",
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await prepareFaceFramingAssets();
