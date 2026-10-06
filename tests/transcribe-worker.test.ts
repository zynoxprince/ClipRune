import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { transcribeSpeechWindows } from "../src/lib/speech-windowing";

const state = vi.hoisted(() => ({
  pipeline: vi.fn(),
  transcribe: vi.fn<typeof transcribeSpeechWindows>(),
  environment: { allowLocalModels: true },
}));
vi.mock("@huggingface/transformers", () => ({
  pipeline: state.pipeline,
  env: state.environment,
}));
vi.mock("../src/lib/speech-windowing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/speech-windowing")>()),
  transcribeSpeechWindows: state.transcribe,
}));

type Request = { audio: Float32Array; language: string };
let worker: {
  onmessage: ((event: MessageEvent<Request>) => Promise<void>) | null;
  postMessage: ReturnType<typeof vi.fn>;
};
function request(audio = new Float32Array(16000), language = "english") {
  return worker.onmessage!(
    new MessageEvent("message", { data: { audio, language } }),
  );
}
function loadedComponents() {
  return {
    model: { config: { max_source_positions: 1500 }, generate: vi.fn() },
    processor: Object.assign(vi.fn(), {
      feature_extractor: {
        config: { sampling_rate: 16000, chunk_length: 30, hop_length: 160 },
      },
    }),
    tokenizer: {
      timestamp_begin: 1000,
      all_special_ids: [],
      decode: vi.fn(() => "hello"),
    },
  };
}
beforeEach(async () => {
  vi.resetModules();
  state.pipeline.mockReset().mockResolvedValue(loadedComponents());
  state.transcribe.mockReset().mockResolvedValue({
    text: "hello",
    chunks: [{ text: "hello", timestamp: [0, 1] }],
  });
  state.environment.allowLocalModels = true;
  worker = { onmessage: null, postMessage: vi.fn() };
  vi.stubGlobal("self", worker);
  await import("../src/workers/transcribe");
});
afterEach(() => vi.unstubAllGlobals());

describe("transcription worker protocol", () => {
  it("initializes the same private local model and preserves complete output", async () => {
    await request(undefined, "japanese");
    expect(state.environment.allowLocalModels).toBe(false);
    expect(state.pipeline).toHaveBeenCalledWith(
      "automatic-speech-recognition",
      "onnx-community/whisper-tiny",
      expect.objectContaining({ dtype: "q8", device: "wasm" }),
    );
    expect(state.transcribe).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ language: "japanese" }),
    );
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "complete",
      output: { text: "hello", chunks: [{ text: "hello", timestamp: [0, 1] }] },
    });
  });
  it("emits truthful window progress and forwards model download progress", async () => {
    state.transcribe.mockImplementation(
      async (_windows, _components, options) => {
        options.onWindow?.(1);
        options.onWindow?.(2);
        options.onWindow?.(3);
        return { text: "", chunks: [] };
      },
    );
    await request(new Float32Array(55 * 16000));
    const statuses = worker.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "status");
    expect(statuses).toEqual([
      {
        type: "status",
        message: "Transcribing audio on your device… window 1 of 3",
      },
      {
        type: "status",
        message: "Transcribing audio on your device… window 2 of 3",
      },
      {
        type: "status",
        message: "Transcribing audio on your device… window 3 of 3",
      },
      { type: "status", message: "Finishing transcript…" },
    ]);
    const progress = { status: "progress", progress: 50 };
    state.pipeline.mock.calls[0][2].progress_callback(progress);
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "progress",
      progress,
    });
  });
  it("ignores another request while loading or transcribing", async () => {
    let load!: (value: ReturnType<typeof loadedComponents>) => void;
    state.pipeline.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = resolve;
        }),
    );
    const first = request();
    await request();
    expect(state.pipeline).toHaveBeenCalledOnce();
    load(loadedComponents());
    await first;
    expect(state.transcribe).toHaveBeenCalledOnce();
    expect(
      worker.postMessage.mock.calls.filter(
        ([message]) => message.type === "complete",
      ),
    ).toHaveLength(1);
  });
  it("fails validation before model loading and does not weaken the 20-minute limit", async () => {
    await request(new Float32Array(0));
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("samples"),
      }),
    );
    await request(new Float32Array(20 * 60 * 16000 + 1));
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("20 minutes"),
      }),
    );
    await request(undefined, "");
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("language"),
      }),
    );
    expect(state.pipeline).not.toHaveBeenCalled();
  });
  it("reports a model failure using the existing error protocol and releases the busy guard", async () => {
    state.transcribe.mockRejectedValueOnce(new Error("model failed"));
    await request();
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "error",
      message: "model failed",
    });
    await request();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "complete" }),
    );
    expect(state.pipeline).toHaveBeenCalledOnce();
  });
});
