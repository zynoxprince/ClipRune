import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { transcribeSpeechWindows } from "../src/lib/speech-windowing";

const state = vi.hoisted(() => ({
  pipeline: vi.fn(),
  openNative: vi.fn(),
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

vi.mock("../src/lib/native-audio-source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/native-audio-source")>()),
  openNativeAudioSource: state.openNative,
}));

type Request = import("../src/lib/transcription-protocol").TranscriptionRequest;
let worker: {
  onmessage: ((event: MessageEvent<Request>) => Promise<void>) | null;
  postMessage: ReturnType<typeof vi.fn>;
};
function request(audio = new Float32Array(16000), language = "english") {
  return worker.onmessage!(
    new MessageEvent("message", {
      data: { type: "transcribe-audio", jobId: "test-job", audio, language },
    }),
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
  const { NativeAudioUnsupportedError } =
    await import("../src/lib/native-audio-source");
  state.openNative
    .mockReset()
    .mockRejectedValue(
      new NativeAudioUnsupportedError(
        "container",
        "Use browser audio preparation.",
      ),
    );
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
  it("requests compatibility audio once before model loading and accepts only that pending job", async () => {
    const source = {
      type: "transcribe-source" as const,
      jobId: "test-job",
      source: new Blob(["source"]),
      duration: 2,
      language: "english",
    };
    await worker.onmessage!(new MessageEvent("message", { data: source }));
    await worker.onmessage!(new MessageEvent("message", { data: source }));
    expect(worker.postMessage).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "needs-audio",
      jobId: "test-job",
      reason: "Use browser audio preparation.",
    });
    expect(state.pipeline).not.toHaveBeenCalled();
    await worker.onmessage!(
      new MessageEvent("message", {
        data: {
          type: "transcribe-audio",
          jobId: "another-job",
          audio: new Float32Array(16000),
          language: "english",
        },
      }),
    );
    expect(state.pipeline).not.toHaveBeenCalled();
    await request();
    expect(state.transcribe).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "complete",
        jobId: "test-job",
      }),
    );
  });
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
      jobId: "test-job",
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
        jobId: "test-job",
        message: "Transcribing audio on your device… window 1 of 3",
      },
      {
        type: "status",
        jobId: "test-job",
        message: "Transcribing audio on your device… window 2 of 3",
      },
      {
        type: "status",
        jobId: "test-job",
        message: "Transcribing audio on your device… window 3 of 3",
      },
      { type: "status", jobId: "test-job", message: "Finishing transcript…" },
    ]);
    const progress = { status: "progress", progress: 50 };
    state.pipeline.mock.calls[0][2].progress_callback(progress);
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "progress",
      jobId: "test-job",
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
        jobId: "test-job",
        message: expect.stringContaining("samples"),
      }),
    );
    await request(new Float32Array(20 * 60 * 16000 + 1));
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        jobId: "test-job",
        message: expect.stringContaining("20 minutes"),
      }),
    );
    await request(undefined, "");
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        jobId: "test-job",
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
      jobId: "test-job",
      message: "model failed",
    });
    await request();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "complete" }),
    );
    expect(state.pipeline).toHaveBeenCalledOnce();
  });
});

function sourceRequest(duration = 2) {
  return worker.onmessage!(
    new MessageEvent("message", {
      data: {
        type: "transcribe-source",
        jobId: "test-job",
        source: new Blob(["source"]),
        duration,
        language: "english",
      },
    }),
  );
}
function nativeSource(duration = 2) {
  const source = {
    metadata: { sampleRate: 16000 },
    dispose: vi.fn(),
    decode: vi.fn(
      async (
        consume: (chunk: {
          startFrame: number;
          sampleRate: number;
          numberOfChannels: number;
          numberOfFrames: number;
          planes: Float32Array[];
        }) => Promise<void>,
      ) => {
        for (
          let startFrame = 0;
          startFrame < duration * 16000;
          startFrame += 4096
        ) {
          const length = Math.min(4096, duration * 16000 - startFrame);
          const plane = Float32Array.from({ length }, (_, index) =>
            startFrame + index < 16000 ? 0 : 0.5,
          );
          await consume({
            startFrame,
            sampleRate: 16000,
            numberOfChannels: 1,
            numberOfFrames: length,
            planes: [plane],
          });
        }
      },
    ),
  };
  return source;
}
function consumeWindows() {
  state.transcribe.mockImplementation(async (windows, _components, options) => {
    let count = 0;
    for await (const window of windows) {
      expect(window.samples.length).toBeGreaterThan(0);
      options.onWindow?.(++count);
    }
    return { text: "hello", chunks: [{ text: "hello", timestamp: [0, 1] }] };
  });
}

describe("native source transcription", () => {
  it("preflights before model initialization, sends one waveform before complete, and disposes the source", async () => {
    const source = nativeSource();
    state.openNative.mockResolvedValue(source);
    consumeWindows();
    await sourceRequest();
    expect(state.openNative.mock.invocationCallOrder[0]).toBeLessThan(
      state.pipeline.mock.invocationCallOrder[0],
    );
    expect(source.decode).toHaveBeenCalledOnce();
    expect(source.dispose).toHaveBeenCalledOnce();
    const messages = worker.postMessage.mock.calls.map(([message]) => message);
    expect(messages.filter((m) => m.type === "needs-audio")).toEqual([]);
    const waveform = messages.find((m) => m.type === "waveform").waveform;
    expect(waveform.duration).toBe(2);
    expect(waveform.peaks.slice(0, 600)).toEqual(new Array(600).fill(0));
    expect(waveform.peaks.slice(600)).toEqual(new Array(600).fill(1));
    expect(messages.slice(-2).map((m) => m.type)).toEqual([
      "waveform",
      "complete",
    ]);
    expect(messages.every((m) => m.jobId === "test-job")).toBe(true);
  });
  it("does not fall back for unsafe presentation metadata", async () => {
    state.openNative.mockRejectedValue(
      new Error("Unsupported MP4 audio presentation: repeated edits."),
    );
    await sourceRequest();
    expect(state.pipeline).not.toHaveBeenCalled();
    expect(worker.postMessage).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("presentation"),
      }),
    );
  });
  it("disposes a preflighted source when model initialization fails before decoding", async () => {
    const source = nativeSource();
    state.openNative.mockResolvedValue(source);
    state.pipeline.mockRejectedValue(new Error("Model unavailable"));
    await sourceRequest();
    expect(source.decode).not.toHaveBeenCalled();
    expect(source.dispose).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "error", message: "Model unavailable" }),
    );
  });
  it("treats decode failures as terminal and never publishes a partial waveform", async () => {
    const source = nativeSource();
    source.decode.mockRejectedValue(new Error("Bad packet clock"));
    state.openNative.mockResolvedValue(source);
    consumeWindows();
    await sourceRequest();
    expect(source.dispose).toHaveBeenCalledOnce();
    const messages = worker.postMessage.mock.calls.map(([m]) => m);
    expect(
      messages.some((m) =>
        ["needs-audio", "waveform", "complete"].includes(m.type),
      ),
    ).toBe(false);
    expect(messages.at(-1)).toEqual({
      type: "error",
      jobId: "test-job",
      message: "Bad packet clock",
    });
  });
  it("holds native production while inference owns a window", async () => {
    const source = nativeSource(55);
    state.openNative.mockResolvedValue(source);
    let producedFrames = 0;
    const original = source.decode.getMockImplementation()!;
    source.decode.mockImplementation((consumer) =>
      original(async (chunk) => {
        await consumer(chunk);
        producedFrames += chunk.numberOfFrames;
      }),
    );
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    state.transcribe.mockImplementation(async (windows) => {
      let count = 0;
      for await (const window of windows) {
        expect(window.samples.length).toBeGreaterThan(0);
        if (++count === 1) {
          entered();
          await blocked;
        }
      }
      return { text: "", chunks: [] };
    });
    const run = sourceRequest(55);
    await ready;
    const atPause = producedFrames;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(producedFrames).toBe(atPause);
    expect(producedFrames).toBeLessThan(33 * 16000);
    release();
    await run;
    expect(producedFrames).toBe(55 * 16000);
    expect(source.dispose).toHaveBeenCalledOnce();
  });
});
