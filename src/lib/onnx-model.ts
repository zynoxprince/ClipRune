import { env, InferenceSession, type Tensor } from "onnxruntime-web/wasm";
import { withoutWeights } from "./onnx-weights";
import { speechEngineFiles } from "./speech-engine";

/** More of them rarely help, as the other processor cores are slower ones. */
const MOST_THREADS = 4;

/** Opens a model with the engine that comes with the app. */
export function openModel(file: Uint8Array): Promise<InferenceSession> {
  env.wasm.wasmPaths = speechEngineFiles(
    env.versions.web!,
    self.location.origin,
  );
  // One core is left for the page. All others wait for the slowest thread. Only
  // pages that are isolated from all others may use more than one.
  env.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(MOST_THREADS, Math.max(1, navigator.hardwareConcurrency - 1))
    : 1;
  const path = "weights";
  return InferenceSession.create(withoutWeights(file, path), {
    executionProviders: ["wasm"],
    externalData: [{ path, data: file }],
  });
}

export type Tensors = InferenceSession.OnnxValueMapType;
/** What a model has worked out, as the numbers that it consists of. */
export const numbersIn = (tensor: Tensors[string]) =>
  (tensor as Tensor).data as Float32Array;

/** Which of some scores is the highest one, counted from the first of them. */
export function mostLikely(
  scores: Float32Array,
  from = 0,
  to = scores.length,
): number {
  let best = from;
  for (let at = from + 1; at < to; at++)
    if (scores[at] > scores[best]) best = at;
  return best - from;
}
