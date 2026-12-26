import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepSpeechModel,
  keptSpeechModels,
  removeSpeechModels,
} from "@/lib/speech-model-store";
import { getSpeechModel, type SpeechModelId } from "@/lib/speech-models";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "@/lib/transcription-protocol";
import { MemoryCaches } from "./helpers/memory-caches";

const FILES = [
  "config.json",
  "onnx/encoder_model_quantized.onnx",
  "onnx/decoder_model_merged_quantized.onnx",
  "preprocessor_config.json",
  "tokenizer.json",
];
let caches: MemoryCaches;
beforeEach(() => {
  caches = new MemoryCaches();
  vi.stubGlobal("caches", caches);
});
afterEach(() => vi.unstubAllGlobals());

/** Puts files where Transformers.js does. */
async function download(
  id: SpeechModelId,
  files = FILES,
  revision = getSpeechModel(id).revision,
) {
  const store = await caches.open("transformers-cache");
  for (const file of files)
    await store.put(
      `https://huggingface.co/${getSpeechModel(id).repository}/resolve/${revision}/${file}`,
      new Response("content"),
    );
}
const kept = async () => (await keptSpeechModels()).map(({ id }) => id);

describe("speech models on this device", () => {
  it("are those with every file of the right snapshot", async () => {
    expect(await kept()).toEqual([]);
    expect(caches.stores.size).toBe(0);
    await download("tiny", FILES.slice(0, 2));
    await download("base", FILES, "an-older-one");
    expect(await kept()).toEqual([]);
    await download("tiny");
    expect(await kept()).toEqual(["tiny"]);
    await download("base");
    expect(await kept()).toEqual(["base", "tiny"]);
    const { files } = getSpeechModel("cohere");
    await download("cohere", Object.keys(files));
    expect(await kept()).toEqual(["cohere", "base", "tiny"]);
    await removeSpeechModels();
    expect(await kept()).toEqual([]);
  });
});

describe("bringing a speech model", () => {
  let worker: FakeWorker;
  class FakeWorker {
    onmessage?: (event: { data: TranscriptionResponse }) => void;
    onerror?: () => void;
    requests: TranscriptionRequest[] = [];
    terminate = vi.fn();
    constructor() {
      // eslint-disable-next-line @typescript-eslint/no-this-alias
      worker = this;
    }
    postMessage(request: TranscriptionRequest) {
      this.requests.push(request);
    }
    answer(message: Record<string, unknown>) {
      const { jobId } = this.requests[0];
      const data = { jobId, ...message } as TranscriptionResponse;
      this.onmessage?.({ data });
    }
    loads(file: string, loaded: number) {
      const progress = { status: "progress", file, loaded };
      this.answer({ type: "progress", progress });
    }
  }
  const start = () => {
    const abort = new AbortController();
    const onProgress = vi.fn();
    const done = keepSpeechModel("base", { signal: abort.signal, onProgress });
    return { abort, onProgress, done };
  };
  beforeEach(() => vi.stubGlobal("Worker", FakeWorker));

  it("counts the bytes of all its files", async () => {
    const { done, onProgress } = start();
    expect(worker.requests[0]).toMatchObject({
      type: "load-model",
      model: "base",
    });
    worker.loads("encoder", 10);
    worker.loads("decoder", 5);
    worker.loads("encoder", 30);
    worker.answer({ type: "progress", progress: { status: "ready" } });
    worker.answer({ jobId: "another", type: "error", message: "Not mine" });
    expect(onProgress.mock.calls.flat()).toEqual([10, 15, 35]);
    worker.answer({ type: "model-ready" });
    await done;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("says what went wrong", async () => {
    const first = start();
    worker.answer({ type: "error", message: "No room" });
    await expect(first.done).rejects.toThrow("No room");
    expect(worker.terminate).toHaveBeenCalledOnce();
    const second = start();
    worker.onerror?.();
    await expect(second.done).rejects.toThrow("could not load");
  });

  it("stops when that is asked for", async () => {
    const { abort, done } = start();
    abort.abort(new Error("Cancelled"));
    await expect(done).rejects.toThrow("Cancelled");
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
