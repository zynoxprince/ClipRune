import { addressOf, MODEL_STORE } from "./model-files";
import {
  SPEECH_MODELS,
  type SpeechModel,
  type SpeechModelId,
} from "./speech-models";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "./transcription-protocol";

/** The speech models that are on this device already. */
export async function keptSpeechModels(): Promise<SpeechModel[]> {
  if (!(await caches.has(MODEL_STORE))) return [];
  const store = await caches.open(MODEL_STORE);
  const kept = new Set((await store.keys()).map(({ url }) => url));
  return SPEECH_MODELS.filter((model) =>
    Object.keys(model.files).every((path) => kept.has(addressOf(model, path))),
  );
}
export const removeSpeechModels = () => caches.delete(MODEL_STORE);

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
