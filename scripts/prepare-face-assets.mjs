import {
  copyFile,
  mkdir,
  readdir,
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
    if (asset.url) {
      await download(asset, target);
      continue;
    }
    const source = path.join(packageRoot, "wasm", asset.name);
    if (!valid(await readFile(source), asset))
      throw new Error(`Pinned face runtime integrity failed: ${asset.name}`);
    await copyFile(source, target);
  }
  await removeOldVersions(destination);
  console.log(
    `Prepared verified, self-hosted face framing assets (Tasks Vision ${manifest.version}).`,
  );
}

async function download({ name, url, ...asset }, target) {
  const temporary = `${target}.${process.pid}.tmp`;
  try {
    // Native fetch is portable; curl also honors HTTPS_PROXY in managed cloud
    // shells. No credentials or proxy values are stored or printed.
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok)
        throw new Error(`Model download returned HTTP ${response.status}`);
      await writeFile(temporary, new Uint8Array(await response.arrayBuffer()));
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
          url,
        ],
        { timeout: 100_000 },
      );
    }
    if (!valid(await readFile(temporary), asset))
      throw new Error(`Pinned face model integrity failed: ${name}`);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Earlier releases of this script left more than 20 MB each. */
async function removeOldVersions(current) {
  const parent = path.dirname(current);
  for (const name of await readdir(parent))
    if (name.startsWith("mediapipe-") && name !== path.basename(current))
      await rm(path.join(parent, name), { recursive: true, force: true });
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await prepareFaceFramingAssets();
