import {
  SPEECH_MODELS,
  type SpeechModel,
  type SpeechModelId,
} from "./speech-models";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "./transcription-protocol";

/** Where Transformers.js keeps what it has downloaded. */
const STORE = "transformers-cache";
/** It asks for more files, but cannot understand anybody without these. */
const FILES = [
  "encoder_model_quantized.onnx",
  "decoder_model_merged_quantized.onnx",
  "tokenizer.json",
  "preprocessor_config.json",
];

/** The speech models that are on this device already. */
export async function keptSpeechModels(): Promise<SpeechModel[]> {
  if (!(await caches.has(STORE))) return [];
  const store = await caches.open(STORE);
  const kept = (await store.keys()).map(({ url }) => url);
  return SPEECH_MODELS.filter(({ repository, revision }) =>
    FILES.every((file) =>
      kept.some(
        (url) =>
          url.includes(`/${repository}/resolve/${revision}/`) &&
          url.endsWith(`/${file}`),
      ),
    ),
  );
}
export const removeSpeechModels = () => caches.delete(STORE);

/** Brings a speech model before it is used for the first time. */
export function keepSpeechModel(
  model: SpeechModelId,
  {
    signal,
    onProgress,
  }: { signal: AbortSignal; onProgress: (bytes: number) => void },
): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const jobId = crypto.randomUUID();
    const worker = new Worker(
      new URL("../workers/transcribe.ts", import.meta.url),
      { type: "module", name: "cliprune-speech-model" },
    );
    const finish = (settle: () => void) => {
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
      settle();
    };
    const fail = (error: unknown) => finish(() => reject(error));
    const onAbort = () => fail(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const loaded = new Map<string, number>();
    worker.onmessage = ({ data }: MessageEvent<TranscriptionResponse>) => {
      if (data?.jobId !== jobId) return;
      if (data.type === "model-ready") finish(resolve);
      else if (data.type === "error") fail(new Error(data.message));
      else if (data.type === "progress") {
        const { file, loaded: bytes } = data.progress;
        if (!file || !bytes) return;
        loaded.set(file, bytes);
        onProgress([...loaded.values()].reduce((sum, size) => sum + size, 0));
      }
    };
    worker.onerror = () =>
      fail(new Error("The speech model could not load. Try again."));
    worker.postMessage({
      type: "load-model",
      jobId,
      model,
    } satisfies TranscriptionRequest);
  });
}
