import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { transcribeSpeechWindows } from "../src/lib/speech-windowing";

const root = path.resolve(__dirname, "..");
const installedEngine = JSON.parse(
  readFileSync(
    path.join(root, "node_modules/onnxruntime-web/package.json"),
    "utf8",
  ),
) as { version: string };

const state = vi.hoisted(() => ({
  loadModel: vi.fn(),
  loadProcessor: vi.fn(),
  loadTokenizer: vi.fn(),
  openNative: vi.fn(),
  transcribe: vi.fn<typeof transcribeSpeechWindows>(),
  bring: vi.fn(),
  open: vi.fn(),
  environment: {
    allowLocalModels: true,
    remotePathTemplate: "{model}/resolve/{revision}/",
    backends: {
      onnx: { versions: { web: "" }, wasm: { wasmPaths: {} as object } },
    },
  },
}));
vi.mock("@huggingface/transformers", () => ({
  WhisperForConditionalGeneration: { from_pretrained: state.loadModel },
  AutoProcessor: { from_pretrained: state.loadProcessor },
  AutoTokenizer: { from_pretrained: state.loadTokenizer },
  env: state.environment,
}));
vi.mock("../src/lib/speech-windowing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/speech-windowing")>()),
  transcribeSpeechWindows: state.transcribe,
}));

vi.mock("../src/lib/model-files", () => ({ getModelFiles: state.bring }));
vi.mock("../src/lib/speech-recognizer", () => ({
  openRecognizer: state.open,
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
function request(
  audio = new Float32Array(16000),
  language = "english",
  model: unknown = "tiny",
) {
  return worker.onmessage!(
    new MessageEvent("message", {
      data: {
        type: "transcribe-audio",
        jobId: "test-job",
        audio,
        language,
        model: model as Request["model"],
      },
    }),
  );
}
function loadedComponents() {
  return {
    model: {
      config: { max_source_positions: 1500 },
      generate: vi.fn(),
      dispose: vi.fn(),
    },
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
  const components = loadedComponents();
  state.loadModel.mockReset().mockResolvedValue(components.model);
  state.loadProcessor.mockReset().mockResolvedValue(components.processor);
  state.loadTokenizer.mockReset().mockResolvedValue(components.tokenizer);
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
  state.environment.remotePathTemplate = "{model}/resolve/{revision}/";
  worker = { onmessage: null, postMessage: vi.fn() };
  const { onnx } = state.environment.backends;
  onnx.versions.web = installedEngine.version;
  onnx.wasm.wasmPaths = {
    mjs: "https://somewhere.example/ort-wasm-simd-threaded.asyncify.mjs",
    wasm: "https://somewhere.example/ort-wasm-simd-threaded.asyncify.wasm",
  };
  vi.stubGlobal("self", {
    ...worker,
    location: new URL("https://cliprune.example/_next/worker.js"),
  });
  worker = self as unknown as typeof worker;
  await import("../src/workers/transcribe");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("transcription worker protocol", () => {
  it("requests compatibility audio once before model loading and accepts only that pending job", async () => {
    const source = {
      type: "transcribe-source" as const,
      jobId: "test-job",
      source: new Blob(["source"]),
      duration: 2,
      language: "english",
      model: "tiny" as const,
    };
    await worker.onmessage!(new MessageEvent("message", { data: source }));
    await worker.onmessage!(new MessageEvent("message", { data: source }));
    expect(worker.postMessage).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "needs-audio",
      jobId: "test-job",
      reason: "This video's format could not be read.",
    });
    expect(state.loadModel).not.toHaveBeenCalled();
    await worker.onmessage!(
      new MessageEvent("message", {
        data: {
          type: "transcribe-audio",
          jobId: "another-job",
          audio: new Float32Array(16000),
          language: "english",
          model: "tiny",
        },
      }),
    );
    expect(state.loadModel).not.toHaveBeenCalled();
    await request();
    expect(state.transcribe).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "complete",
        jobId: "test-job",
      }),
    );
  });
  it("only uses the engine that comes with the app", () => {
    const files = Object.values(
      state.environment.backends.onnx.wasm.wasmPaths,
    ).map((file) => new URL(file));
    expect(files.map(({ href }) => href)).toEqual([
      `https://cliprune.example/speech-engine/${installedEngine.version}/ort-wasm-simd-threaded.mjs`,
      `https://cliprune.example/speech-engine/${installedEngine.version}/ort-wasm-simd-threaded.wasm`,
    ]);
    // `npm ci` puts them there.
    for (const { pathname } of files)
      expect(existsSync(path.join(root, "public", pathname)), pathname).toBe(
        true,
      );
  });
  it("loads the pinned Tiny model and preserves complete output", async () => {
    await request(undefined, "japanese");
    expect(state.environment.allowLocalModels).toBe(false);
    expect(state.loadModel).toHaveBeenCalledWith(
      "onnx-community/whisper-tiny",
      expect.objectContaining({
        dtype: "q8",
        device: "wasm",
        revision: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
      }),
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
        message: "Listening… window 1 of 3",
      },
      {
        type: "status",
        jobId: "test-job",
        message: "Listening… window 2 of 3",
      },
      {
        type: "status",
        jobId: "test-job",
        message: "Listening… window 3 of 3",
      },
      { type: "status", jobId: "test-job", message: "Finishing transcript…" },
    ]);
    const progress = { status: "progress", progress: 50 };
    state.loadModel.mock.calls[0][1].progress_callback(progress);
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "progress",
      jobId: "test-job",
      progress,
    });
  });
  it("brings a model before anything has to be understood", async () => {
    const progress = { status: "progress", file: "decoder.onnx", loaded: 4096 };
    state.loadModel.mockImplementation(async (_model, options) => {
      options.progress_callback(progress);
      return loadedComponents().model;
    });
    const data: Request = { type: "load-model", jobId: "ahead", model: "base" };
    await worker.onmessage!(new MessageEvent("message", { data }));
    expect(worker.postMessage.mock.calls.flat()).toEqual([
      { type: "progress", jobId: "ahead", progress },
      { type: "model-ready", jobId: "ahead" },
    ]);
    expect(state.loadModel.mock.calls[0][0]).toBe(
      "onnx-community/whisper-base",
    );
    expect(state.loadProcessor).toHaveBeenCalledOnce();
    expect(state.loadTokenizer).toHaveBeenCalledOnce();
    expect(state.transcribe).not.toHaveBeenCalled();
  });

  it("says that a model is missing when there is no connection", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    state.loadModel.mockRejectedValue(new TypeError("Failed to fetch"));
    await request();
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: "error",
      jobId: "test-job",
      message: expect.stringContaining(
        "This speech model is not on this device yet.",
      ),
    });
  });

  it("ignores another request while loading or transcribing", async () => {
    let load!: (value: ReturnType<typeof loadedComponents>["model"]) => void;
    state.loadModel.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = resolve;
        }),
    );
    const first = request();
    await request();
    expect(state.loadModel).toHaveBeenCalledOnce();
    load(loadedComponents().model);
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
    expect(state.loadModel).not.toHaveBeenCalled();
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
    expect(state.loadModel).toHaveBeenCalledOnce();
  });
});

function sourceRequest(
  duration = 2,
  model: unknown = "tiny",
  language = "english",
  excerpt?: Extract<Request, { type: "transcribe-source" }>["excerpt"],
) {
  return worker.onmessage!(
    new MessageEvent("message", {
      data: {
        type: "transcribe-source",
        jobId: "test-job",
        source: new Blob(["source"]),
        duration,
        excerpt,
        language,
        model: model as Request["model"],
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
      state.loadModel.mock.invocationCallOrder[0],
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
  it("listens to an excerpt as if there was nothing else", async () => {
    const source = nativeSource();
    state.openNative.mockResolvedValue(source);
    const heard: number[] = [];
    state.transcribe.mockImplementation(async (windows, _, options) => {
      for await (const window of windows) heard.push(...window.samples);
      options.onWindow?.(1);
      return { text: "hello", chunks: [{ text: "hello", timestamp: [0, 1] }] };
    });
    // Half a second from both sides of the moment in which it gets loud.
    await sourceRequest(2, undefined, "english", {
      duration: 1,
      stretches: [
        { start: 0, end: 0.5, from: { start: 0.2, end: 0.7 } },
        { start: 0.5, end: 1, from: { start: 1.4, end: 1.9 } },
      ],
    });
    expect(source.decode).toHaveBeenCalledWith(expect.any(Function), {
      startTime: 0.2,
      endTime: 1.9,
      skip: [[0.7, 1.4]],
    });
    expect(heard.slice(0, 8_000)).toEqual(new Array(8_000).fill(0));
    expect(heard.slice(8_000, 16_000)).toEqual(new Array(8_000).fill(0.5));
    const messages = worker.postMessage.mock.calls.map(([message]) => message);
    expect(messages.at(-1)).toMatchObject({ type: "complete" });
    // A waveform is about all of a source, or about nothing.
    expect(messages.some(({ type }) => type === "waveform")).toBe(false);
  });
  it("only counts what is wanted of a very long source", async () => {
    vi.stubGlobal("AudioDecoder", class {});
    const source = nativeSource(1);
    state.openNative.mockResolvedValue(source);
    consumeWindows();
    const day = 20 * 3600;
    await sourceRequest(day);
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("up to 4 hours"),
      }),
    );
    const from = { start: 0, end: 1 };
    await sourceRequest(day, undefined, "english", {
      duration: 1,
      stretches: [{ ...from, from }],
    });
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "complete" }),
    );
  });
  it("does not fall back for unsafe presentation metadata", async () => {
    state.openNative.mockRejectedValue(
      new Error("Unsupported MP4 audio presentation: repeated edits."),
    );
    await sourceRequest();
    expect(state.loadModel).not.toHaveBeenCalled();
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
    state.loadModel.mockRejectedValue(new Error("Model unavailable"));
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
  it("shows percent and time left for a long video, and passes on its text", async () => {
    vi.stubGlobal("AudioDecoder", class {});
    // Nothing but silence, quickly made: forty minutes of it.
    const duration = 2400;
    const source = nativeSource(duration);
    source.decode.mockImplementation(async (consume) => {
      for (let second = 0; second < duration; second++)
        await consume({
          startFrame: second * 16000,
          sampleRate: 16000,
          numberOfChannels: 1,
          numberOfFrames: 16000,
          planes: [new Float32Array(16000)],
        });
    });
    state.openNative.mockResolvedValue(source);
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const chunk = {
      text: "So",
      timestamp: [0, 1] as [number, number],
    };
    state.transcribe.mockImplementation(
      async (windows, _components, options) => {
        let count = 0;
        for await (const window of windows) {
          expect(window.samples.length).toBeGreaterThan(0);
          now += 5000;
          if (!count) options.onSegments?.([chunk]);
          options.onWindow?.(++count);
        }
        expect(count).toBe(120);
        return { text: "So", chunks: [chunk] };
      },
    );
    await sourceRequest(duration);
    const messages = worker.postMessage.mock.calls.map(([message]) => message);
    const statuses = messages
      .filter((message) => message.type === "status")
      .map((message) => message.message);
    const prefix = "Listening… ";
    expect(statuses[0]).toBe(`${prefix}0%`);
    expect(statuses[60]).toBe(`${prefix}50% · about 5 min left`);
    expect(statuses.at(-2)).toBe(`${prefix}99% · less than a minute left`);
    expect(statuses.at(-1)).toBe("Finishing transcript…");
    expect(messages.filter((message) => message.type === "partial")).toEqual([
      { type: "partial", jobId: "test-job", part: { chunks: [chunk] } },
    ]);
    expect(messages.at(-1).type).toBe("complete");
  });
  it("explains what to do with a long video it cannot stream", async () => {
    vi.stubGlobal("AudioDecoder", class {});
    await sourceRequest(2400);
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: "error",
      jobId: "test-job",
      message:
        "This video's format could not be read. Re-export this video as MP4 with AAC audio to transcribe it.",
    });
    expect(state.loadModel).not.toHaveBeenCalled();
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

describe("speech model selection", () => {
  it.each([
    ["tiny", "ff4177021cc41f7db950912b73ea4fdf7d01d8e7"],
    ["base", "1846881b6b3a3024392c1eea3ad983695bc23925"],
  ])("pins every public component for %s", async (id, revision) => {
    await request(undefined, "hindi", id);
    const repository = `onnx-community/whisper-${id}`;
    expect(state.environment.remotePathTemplate).toBe(
      `{model}/resolve/${revision}/`,
    );
    expect(state.loadModel).toHaveBeenCalledWith(
      repository,
      expect.objectContaining({ revision, dtype: "q8", device: "wasm" }),
    );
    expect(state.loadProcessor).toHaveBeenCalledWith(
      repository,
      expect.objectContaining({ revision }),
    );
    expect(state.loadTokenizer).toHaveBeenCalledWith(
      repository,
      expect.objectContaining({ revision }),
    );
    expect(state.transcribe).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ language: "hindi" }),
    );
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "complete" }),
    );
  });
  it.each(["large", "https://example.com/model", null, {}, 1])(
    "rejects unknown model %j before preflight or download",
    async (model) => {
      await sourceRequest(2, model);
      expect(state.openNative).not.toHaveBeenCalled();
      expect(state.loadModel).not.toHaveBeenCalled();
      expect(state.loadProcessor).not.toHaveBeenCalled();
      expect(state.loadTokenizer).not.toHaveBeenCalled();
      expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: "error",
          message: expect.stringContaining("supported speech model"),
        }),
      );
    },
  );
  it("keeps the selected Base model through preflight fallback", async () => {
    await sourceRequest(2, "base", "japanese");
    expect(state.loadModel).not.toHaveBeenCalled();
    await request(undefined, "japanese", "base");
    expect(state.loadModel).toHaveBeenCalledWith(
      "onnx-community/whisper-base",
      expect.objectContaining({
        revision: "1846881b6b3a3024392c1eea3ad983695bc23925",
      }),
    );
    expect(state.transcribe).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ language: "japanese" }),
    );
  });
  it.each([
    ["tiny", "japanese"],
    ["base", "english"],
  ])(
    "rejects changed fallback settings %s/%s before downloading",
    async (model, language) => {
      await sourceRequest(2, "base", "japanese");
      await request(undefined, language, model);
      expect(state.loadModel).not.toHaveBeenCalled();
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: "error",
          message: expect.stringContaining("settings changed"),
        }),
      );
    },
  );
  it("cannot reuse Tiny weights for a later Base request", async () => {
    await request(undefined, "english", "tiny");
    await request(undefined, "english", "base");
    expect(state.loadModel).toHaveBeenCalledOnce();
    expect(state.transcribe).toHaveBeenCalledOnce();
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "error",
        message: expect.stringContaining("new transcription"),
      }),
    );
  });
  it.each(["processor", "tokenizer"] as const)(
    "disposes initialized weights and source when the %s cannot load",
    async (component) => {
      const source = nativeSource();
      const components = loadedComponents();
      state.openNative.mockResolvedValue(source);
      state.loadModel.mockResolvedValue(components.model);
      (component === "processor"
        ? state.loadProcessor
        : state.loadTokenizer
      ).mockRejectedValue(new Error(`${component} unavailable`));
      await sourceRequest(2, "base");
      expect(components.model.dispose).toHaveBeenCalledOnce();
      expect(source.dispose).toHaveBeenCalledOnce();
      expect(source.decode).not.toHaveBeenCalled();
      expect(state.transcribe).not.toHaveBeenCalled();
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: "error",
          message: `${component} unavailable`,
        }),
      );
    },
  );
});

describe("models other than Whisper", () => {
  const files = { bytes: vi.fn(), text: vi.fn() };
  const said = [
    { text: "Hello", start: 0.2, end: 0.5 },
    { text: "there.", start: 0.5, end: 0.9 },
  ];
  const messages = () =>
    worker.postMessage.mock.calls.map(([{ jobId, ...message }]) => {
      expect(jobId).toBe("test-job");
      return message;
    });
  const loud = (seconds: number) => new Float32Array(seconds * 16000).fill(0.1);
  beforeEach(() => {
    state.bring.mockReset().mockResolvedValue(files);
    state.open.mockReset().mockResolvedValue({
      listen: async () => said,
      windows: { enough: 480_000, split: () => 320_000 },
    });
  });

  it("bring their own files, and tell how far that is", async () => {
    const bytes = 436_871_043;
    state.bring.mockImplementation(async (_model, onProgress) => {
      for (const part of [0.102, 0.104, 0.502, 1])
        onProgress(Math.round(bytes * part));
      return files;
    });
    await request(loud(1), "spanish", "cohere");
    expect(state.loadModel).not.toHaveBeenCalled();
    expect(state.open).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "cohere" }),
      files,
      "spanish",
    );
    const progress = messages().filter(({ type }) => type === "progress");
    // Whole percents are enough.
    expect(progress.map(({ progress }) => progress)).toEqual([
      ...[
        [10, 0.102],
        [50, 0.502],
        [100, 1],
      ].map(([progress, part]) => ({
        ...{ status: "progress", file: "cohere", progress },
        loaded: Math.round(bytes * part),
      })),
      { status: "loading" },
    ]);
  });
  it("tell that they wait for their files, and that they go on", async () => {
    state.bring.mockImplementation(async (_model, onProgress) => {
      const loaded = 218_435_522;
      for (const isInterrupted of [false, true, true, false])
        onProgress(loaded, isInterrupted);
      return files;
    });
    await request(loud(1), "spanish", "cohere");
    const progress = messages().filter(({ type }) => type === "progress");
    expect(
      progress.map(({ progress }) => [
        progress.progress,
        progress.isInterrupted,
      ]),
    ).toEqual([
      [50, undefined],
      [50, true],
      [50, undefined],
      [undefined, undefined],
    ]);
  });
  it("tell when every word is said, window by window", async () => {
    await request(loud(50), "english", "cohere");
    const chunks = said.map(({ text, start, end }) => ({
      text,
      timestamp: [start, end],
    }));
    const [first, second] = messages().filter(({ type }) => type === "partial");
    expect(first.part).toEqual({ chunks, words: said });
    expect(second.part.words[0]).toMatchObject({ text: "Hello", start: 20.2 });
    expect(
      messages()
        .filter(({ type }) => type === "status")
        .map(({ message }) => message),
    ).toEqual([
      "Listening… 0%",
      "Listening… 40%",
      "Listening… 80%",
      "Finishing transcript…",
    ]);
    expect(messages().at(-1)).toMatchObject({
      type: "complete",
      output: { text: "Hello there. Hello there. Hello there." },
    });
  });
  it("only promise what they know", async () => {
    await request(loud(1), "russian", "gigaam");
    const { output } = messages().at(-1);
    expect(output.chunks).toHaveLength(2);
    expect(output).not.toHaveProperty("words");
  });
  it("can be brought before anything has to be understood", async () => {
    const data: Request = {
      ...{ type: "load-model", jobId: "test-job", model: "indic" },
    };
    await worker.onmessage!(new MessageEvent("message", { data }));
    expect(state.bring).toHaveBeenCalledOnce();
    expect(state.open).not.toHaveBeenCalled();
    expect(messages()).toEqual([{ type: "model-ready" }]);
  });
  it("say what is missing without a connection", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    state.bring.mockRejectedValue(new TypeError("Failed to fetch"));
    await request(loud(1), "hindi", "indic");
    expect(messages().at(-1)).toEqual({
      type: "error",
      message:
        "This speech model is not on this device yet. Connect to the internet once to get it.",
    });
  });
  it("say when a device is too small for them", async () => {
    state.open.mockRejectedValue(
      new RangeError("Array buffer allocation failed"),
    );
    await request(loud(1), "english", "cohere");
    expect(messages().at(-1).message).toContain(
      "too little free memory for Cohere Transcribe",
    );
    state.open.mockRejectedValue(new Error("This is no ONNX model."));
    await request(loud(1), "english", "cohere");
    expect(messages().at(-1).message).toBe("This is no ONNX model.");
  });
});
