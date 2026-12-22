/** Where `scripts/prepare-assets.mjs` puts the ONNX Runtime. */
const FOLDER = "/speech-engine";

/**
 * The files of the engine that recognizes speech on the device. By default
 * they would come from a public host, and in a build that can also drive a
 * graphics card. The plain one is half the size and quicker on the processor,
 * which is all that Whisper uses here. The version is part of the address
 * because browsers keep these files.
 */
export function speechEngineFiles(version: string, origin: string) {
  const at = (extension: string) =>
    new URL(
      `${FOLDER}/${encodeURIComponent(version)}/ort-wasm-simd-threaded.${extension}`,
      origin,
    ).href;
  return { mjs: at("mjs"), wasm: at("wasm") };
}
