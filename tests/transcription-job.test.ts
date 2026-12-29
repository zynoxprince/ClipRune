import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTranscriptionJob } from "../src/lib/transcription-job";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "../src/lib/transcription-protocol";
import type { prepareAudioSamples } from "../src/lib/audio-preparation";

type WithoutJobId<T> = T extends unknown ? Omit<T, "jobId"> : never;

const state = vi.hoisted(() => ({
  prepare: vi.fn<typeof prepareAudioSamples>(),
}));
vi.mock("../src/lib/audio-preparation", async (original) => ({
  ...(await original<typeof import("../src/lib/audio-preparation")>()),
  prepareAudioSamples: state.prepare,
}));

class FakeWorker {
  static workers: FakeWorker[] = [];
  onmessage: ((event: { data: TranscriptionResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  requests: { message: TranscriptionRequest; transfer: Transferable[] }[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.workers.push(this);
  }
  postMessage(message: TranscriptionRequest, transfer: Transferable[]) {
    this.requests.push({ message, transfer });
  }
  get jobId() {
    return this.requests[0].message.jobId;
  }
  emit(data: WithoutJobId<TranscriptionResponse>, jobId = this.jobId) {
    this.onmessage?.({ data: { ...data, jobId } as TranscriptionResponse });
  }
}
const output = {
  text: "Hello",
  chunks: [{ text: "Hello", timestamp: [0, 1] as [number, number] }],
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function start(
  model: "tiny" | "base" = "tiny",
  excerpt?: Parameters<typeof runTranscriptionJob>[0]["excerpt"],
) {
  const controller = new AbortController();
  const options = {
    source: new Blob(["source"]),
    duration: 2,
    excerpt,
    language: "english",
    model,
    signal: controller.signal,
    onStatus: vi.fn(),
    onWaveform: vi.fn(),
    onPartial: vi.fn(),
  };
  const promise = runTranscriptionJob(options);
  return { options, controller, promise, worker: FakeWorker.workers.at(-1)! };
}
async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  FakeWorker.workers = [];
  state.prepare.mockReset();
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

describe("what a speech job says about its model", () => {
  it("is how much of it is here, and whether it has to wait", () => {
    const { worker, options } = start();
    const tell = (progress: object) =>
      worker.emit({
        type: "progress",
        progress: { status: "progress", ...progress },
      });
    tell({ progress: 38.6 });
    tell({ progress: 39, isInterrupted: true });
    tell({ status: "loading" });
    worker.emit({ type: "status", message: "Listening… 0%" });
    expect(options.onStatus.mock.calls).toEqual([
      ["Downloading speech model… 39%"],
      ["Downloading speech model… 39% · interrupted, trying again"],
      ["Loading speech model…"],
      ["Listening… 0%", true],
    ]);
  });
});

describe("speech job ownership", () => {
  it("sends the source without materializing PCM and releases its worker after success", async () => {
    const job = start();
    const read = vi.spyOn(job.options.source, "arrayBuffer");
    expect(job.worker.requests[0].message).toMatchObject({
      type: "transcribe-source",
      source: job.options.source,
      duration: 2,
      language: "english",
      model: "tiny",
    });
    expect(job.worker.requests[0].transfer).toEqual([]);
    job.worker.emit({
      type: "waveform",
      waveform: { peaks: [0, 1], duration: 2 },
    });
    job.worker.emit({ type: "complete", output });
    expect(await job.promise).toEqual(output);
    expect(read).not.toHaveBeenCalled();
    expect(state.prepare).not.toHaveBeenCalled();
    expect(job.options.onWaveform).toHaveBeenCalledOnce();
    expect(job.worker.terminate).toHaveBeenCalledOnce();
    job.controller.abort();
    expect(job.worker.terminate).toHaveBeenCalledOnce();
  });

  it("ignores stale IDs and queued events after cancellation while a newer job proceeds", async () => {
    const first = start();
    const queued = first.worker.onmessage!;
    const rejected = expect(first.promise).rejects.toMatchObject({
      name: "AbortError",
    });
    first.controller.abort();
    await rejected;
    const second = start();
    expect(second.worker.jobId).not.toBe(first.worker.jobId);
    second.worker.emit(
      { type: "status", message: "stale" },
      first.worker.jobId,
    );
    second.worker.emit({ type: "complete", output }, first.worker.jobId);
    queued({ data: { type: "complete", output, jobId: first.worker.jobId } });
    queued({
      data: {
        type: "waveform",
        waveform: { peaks: [1], duration: 2 },
        jobId: first.worker.jobId,
      },
    });
    expect(second.options.onStatus).not.toHaveBeenCalled();
    expect(first.options.onWaveform).not.toHaveBeenCalled();
    expect(second.worker.terminate).not.toHaveBeenCalled();
    second.worker.emit({ type: "complete", output });
    expect(await second.promise).toEqual(output);
  });

  it("ignores queued duplicate completion and every late event after natural success", async () => {
    const first = start();
    const queuedMessage = first.worker.onmessage!;
    const queuedError = first.worker.onerror!;
    const queuedMessageError = first.worker.onmessageerror!;
    first.worker.emit({
      type: "waveform",
      waveform: { peaks: [0, 1], duration: 2 },
    });
    first.worker.emit({ type: "complete", output });
    await expect(first.promise).resolves.toEqual(output);
    expect(first.worker.onmessage).toBeNull();
    expect(first.worker.onerror).toBeNull();
    expect(first.worker.onmessageerror).toBeNull();

    const second = start();
    const lateMessages: WithoutJobId<TranscriptionResponse>[] = [
      { type: "complete", output },
      { type: "needs-audio", reason: "late fallback" },
      { type: "status", message: "late status" },
      { type: "progress", progress: { status: "progress", progress: 100 } },
      { type: "waveform", waveform: { peaks: [1], duration: 2 } },
      { type: "error", message: "late error" },
    ];
    for (const data of lateMessages) {
      queuedMessage({
        data: { ...data, jobId: first.worker.jobId } as TranscriptionResponse,
      });
      second.worker.emit(data, first.worker.jobId);
    }
    queuedError();
    queuedMessageError();
    expect(first.options.onWaveform).toHaveBeenCalledOnce();
    expect(first.options.onStatus).not.toHaveBeenCalled();
    expect(first.worker.terminate).toHaveBeenCalledOnce();
    expect(second.options.onWaveform).not.toHaveBeenCalled();
    expect(second.options.onStatus).not.toHaveBeenCalled();
    expect(second.worker.terminate).not.toHaveBeenCalled();
    expect(state.prepare).not.toHaveBeenCalled();
    second.worker.emit({
      type: "waveform",
      waveform: { peaks: [0, 1], duration: 2 },
    });
    second.worker.emit({ type: "complete", output });
    await expect(second.promise).resolves.toEqual(output);
  });

  it("allows one compatibility decode, transfers its PCM, and emits its waveform once", async () => {
    const pending = deferred<Float32Array>();
    state.prepare.mockReturnValue(pending.promise);
    const job = start();
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    job.worker.emit({ type: "needs-audio", reason: "duplicate" });
    expect(state.prepare).toHaveBeenCalledOnce();
    expect(state.prepare).toHaveBeenCalledWith(
      job.options.source,
      expect.objectContaining({ signal: expect.any(AbortSignal), duration: 2 }),
    );
    const audio = new Float32Array([0, 1, -0.5]);
    pending.resolve(audio);
    await tick();
    expect(job.worker.requests).toHaveLength(2);
    expect(job.worker.requests[1]).toEqual({
      message: {
        type: "transcribe-audio",
        jobId: job.worker.jobId,
        audio,
        language: "english",
        model: "tiny",
      },
      transfer: [audio.buffer],
    });
    job.worker.emit({
      type: "waveform",
      waveform: { peaks: [1], duration: 2 },
    });
    job.worker.emit({ type: "complete", output });
    await job.promise;
    expect(job.options.onWaveform).toHaveBeenCalledOnce();
  });

  it("asks for nothing but an excerpt, also from sound in memory", async () => {
    const stretch = { start: 0, end: 0.5, from: { start: 1, end: 1.5 } };
    const excerpt = { duration: 0.5, stretches: [stretch] };
    const all = Float32Array.from({ length: 32_000 }, (_, at) => at / 32_000);
    state.prepare.mockResolvedValue(all);
    const job = start("tiny", excerpt);
    expect(job.worker.requests[0].message).toMatchObject({
      type: "transcribe-source",
      duration: 2,
      excerpt,
    });
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    await tick();
    const { message, transfer } = job.worker.requests[1];
    if (message.type !== "transcribe-audio") throw new Error(message.type);
    expect(message.audio).toEqual(all.slice(16_000, 24_000));
    expect(transfer).toEqual([message.audio.buffer]);
    // Now that it was heard as a whole, its waveform is known as well.
    expect(job.options.onWaveform).toHaveBeenCalledOnce();
    expect(job.options.onWaveform.mock.calls[0][0].duration).toBe(2);
    job.worker.emit({ type: "complete", output });
    await job.promise;
    // Nobody hears of excerpts where there is none.
    expect(start().worker.requests[0].message).not.toHaveProperty("excerpt");
  });

  it("keeps the selected Base model through fallback when caller options change while preparation awaits", async () => {
    const pending = deferred<Float32Array>();
    state.prepare.mockReturnValue(pending.promise);
    const job = start("base");
    expect(job.worker.requests[0].message).toMatchObject({
      type: "transcribe-source",
      model: "base",
    });
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    expect(state.prepare).toHaveBeenCalledOnce();
    job.options.model = "tiny";
    const audio = new Float32Array([0, 0.5, -0.5]);
    pending.resolve(audio);
    await tick();
    expect(job.worker.requests).toHaveLength(2);
    expect(job.worker.requests[1]).toEqual({
      message: {
        type: "transcribe-audio",
        jobId: job.worker.jobId,
        audio,
        language: "english",
        model: "base",
      },
      transfer: [audio.buffer],
    });
    job.worker.emit({ type: "complete", output });
    await expect(job.promise).resolves.toEqual(output);
    expect(job.worker.terminate).toHaveBeenCalledOnce();
  });

  it.each([
    ["base", "tiny"],
    ["tiny", "base"],
  ] as const)(
    "lets a retry choose %s then %s without inheriting an aborted job's model or fallback work",
    async (firstModel, retryModel) => {
      const abandoned = deferred<Float32Array>();
      const replacement = deferred<Float32Array>();
      state.prepare
        .mockReturnValueOnce(abandoned.promise)
        .mockReturnValueOnce(replacement.promise);
      const first = start(firstModel);
      first.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
      const firstRejected = expect(first.promise).rejects.toMatchObject({
        name: "AbortError",
      });
      first.controller.abort();
      await firstRejected;
      const retry = start(retryModel);
      retry.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
      expect(retry.worker.jobId).not.toBe(first.worker.jobId);
      abandoned.resolve(new Float32Array([1]));
      replacement.resolve(new Float32Array([0, 1]));
      await tick();
      expect(first.worker.requests).toHaveLength(1);
      expect(first.worker.requests[0].message).toMatchObject({
        type: "transcribe-source",
        model: firstModel,
      });
      expect(retry.worker.requests.map(({ message }) => message)).toEqual([
        {
          type: "transcribe-source",
          jobId: retry.worker.jobId,
          source: retry.options.source,
          duration: 2,
          language: "english",
          model: retryModel,
        },
        {
          type: "transcribe-audio",
          jobId: retry.worker.jobId,
          audio: new Float32Array([0, 1]),
          language: "english",
          model: retryModel,
        },
      ]);
      expect(first.options.onWaveform).not.toHaveBeenCalled();
      expect(first.worker.terminate).toHaveBeenCalledOnce();
      retry.worker.emit({ type: "complete", output });
      await expect(retry.promise).resolves.toEqual(output);
      expect(retry.worker.terminate).toHaveBeenCalledOnce();
    },
  );

  it.each(["unknown", "", "onnx-community/whisper-base", null, 42, {}])(
    "rejects unknown model %j before creating a worker or preparing audio",
    async (model) => {
      await expect(
        runTranscriptionJob({
          source: new Blob(["source"]),
          duration: 2,
          language: "english",
          model: model as Parameters<typeof runTranscriptionJob>[0]["model"],
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow();
      expect(FakeWorker.workers).toHaveLength(0);
      expect(state.prepare).not.toHaveBeenCalled();
    },
  );

  it.each(["resolve", "reject"] as const)(
    "observes late fallback %s without posting or publishing after abort",
    async (outcome) => {
      const pending = deferred<Float32Array>();
      state.prepare.mockReturnValue(pending.promise);
      const job = start();
      job.worker.emit({ type: "needs-audio", reason: "unsupported" });
      const rejected = expect(job.promise).rejects.toMatchObject({
        name: "AbortError",
      });
      job.controller.abort();
      await rejected;
      if (outcome === "resolve") pending.resolve(new Float32Array([1]));
      else pending.reject(new Error("late native error"));
      state.prepare.mock.calls[0][1]?.onStage?.("late stage");
      await tick();
      expect(job.worker.requests).toHaveLength(1);
      expect(job.options.onWaveform).not.toHaveBeenCalled();
      expect(job.options.onStatus).not.toHaveBeenCalled();
      expect(job.worker.terminate).toHaveBeenCalledOnce();
    },
  );

  it("rejects a current fallback decode failure and releases its pending job", async () => {
    const pending = deferred<Float32Array>();
    state.prepare.mockReturnValue(pending.promise);
    const job = start();
    const rejected = expect(job.promise).rejects.toThrow("audio decode failed");
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    const fallbackSignal = state.prepare.mock.calls[0][1]!.signal!;
    pending.reject(new Error("audio decode failed"));
    await rejected;
    expect(fallbackSignal.aborted).toBe(true);
    expect(job.worker.requests).toHaveLength(1);
    expect(job.options.onWaveform).not.toHaveBeenCalled();
    expect(job.worker.terminate).toHaveBeenCalledOnce();
    expect(job.worker.onmessage).toBeNull();
  });

  it("does not transfer fallback PCM when the waveform consumer cancels the job", async () => {
    state.prepare.mockResolvedValue(new Float32Array([0, 1, -0.5]));
    const job = start();
    job.options.onWaveform.mockImplementation(() => job.controller.abort());
    const rejected = expect(job.promise).rejects.toMatchObject({
      name: "AbortError",
    });
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    await rejected;
    await tick();
    expect(job.options.onWaveform).toHaveBeenCalledOnce();
    expect(job.worker.requests).toHaveLength(1);
    expect(job.worker.terminate).toHaveBeenCalledOnce();
    expect(state.prepare.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("rejects a throwing fallback post without leaving a worker or decode alive", async () => {
    state.prepare.mockResolvedValue(new Float32Array([0, 1, -0.5]));
    const job = start();
    const post = vi.spyOn(job.worker, "postMessage").mockImplementation(() => {
      throw new DOMException("PCM transfer failed", "DataCloneError");
    });
    const rejected = expect(job.promise).rejects.toThrow("PCM transfer failed");
    job.worker.emit({ type: "needs-audio", reason: "unsupported codec" });
    await rejected;
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0][0]).toMatchObject({
      type: "transcribe-audio",
      jobId: job.worker.jobId,
    });
    expect(job.options.onWaveform).toHaveBeenCalledOnce();
    expect(state.prepare.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(job.worker.terminate).toHaveBeenCalledOnce();
    expect(job.worker.onmessage).toBeNull();
    post.mockRestore();
  });

  it("passes on what was recognized so far, until the job ends", async () => {
    const job = start();
    const queued = job.worker.onmessage!;
    const part = { chunks: [{ text: "So", timestamp: [0, 1] as const }] };
    const message = { type: "partial", part } as unknown as Parameters<
      typeof job.worker.emit
    >[0];
    job.worker.emit(message);
    expect(job.options.onPartial).toHaveBeenCalledExactlyOnceWith(part);
    job.controller.abort();
    await expect(job.promise).rejects.toMatchObject({ name: "AbortError" });
    queued({
      data: { ...message, jobId: job.worker.jobId } as TranscriptionResponse,
    });
    expect(job.options.onPartial).toHaveBeenCalledOnce();
  });

  it("refuses to run compatibility recognition after native work begins", async () => {
    const job = start();
    const rejected = expect(job.promise).rejects.toThrow("after starting");
    job.worker.emit({ type: "status", message: "Transcribing" });
    job.worker.emit({ type: "needs-audio", reason: "late decoder error" });
    await rejected;
    expect(state.prepare).not.toHaveBeenCalled();
    expect(job.worker.terminate).toHaveBeenCalledOnce();
  });

  it.each(["worker", "message", "reported"] as const)(
    "releases resources on a %s error without attempting fallback",
    async (kind) => {
      const job = start();
      const rejected = expect(job.promise).rejects.toThrow();
      if (kind === "worker") job.worker.onerror?.();
      else if (kind === "message") job.worker.onmessageerror?.();
      else job.worker.emit({ type: "error", message: "decoder failed" });
      await rejected;
      expect(job.worker.terminate).toHaveBeenCalledOnce();
      expect(state.prepare).not.toHaveBeenCalled();
    },
  );

  it("cleans up when posting throws or a consumer callback fails", async () => {
    const post = vi
      .spyOn(FakeWorker.prototype, "postMessage")
      .mockImplementationOnce(() => {
        throw new Error("clone failed");
      });
    const failedPost = start();
    await expect(failedPost.promise).rejects.toThrow("clone failed");
    expect(failedPost.worker.terminate).toHaveBeenCalledOnce();
    post.mockRestore();
    const job = start();
    job.options.onWaveform.mockImplementation(() => {
      throw new Error("quota");
    });
    const rejected = expect(job.promise).rejects.toThrow("quota");
    job.worker.emit({
      type: "waveform",
      waveform: { peaks: [1], duration: 2 },
    });
    await rejected;
    expect(job.worker.terminate).toHaveBeenCalledOnce();
  });

  it("rejects aborts and invalid sources before allocating a worker", async () => {
    const controller = new AbortController();
    const options = {
      source: new Blob(["source"]),
      duration: 2,
      language: "english",
      model: "tiny" as const,
      signal: controller.signal,
    };
    for (const duration of [0, -1, NaN, Infinity, 1200.1])
      await expect(
        runTranscriptionJob({ ...options, duration }),
      ).rejects.toThrow();
    await expect(
      runTranscriptionJob({ ...options, source: new Blob() }),
    ).rejects.toThrow();
    const large = new Blob(["large"]);
    Object.defineProperty(large, "size", { value: 100 * 1024 * 1024 + 1 });
    await expect(
      runTranscriptionJob({ ...options, source: large }),
    ).rejects.toThrow("100 MiB");
    await expect(
      runTranscriptionJob({ ...options, language: " " }),
    ).rejects.toThrow();
    controller.abort();
    await expect(runTranscriptionJob(options)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(FakeWorker.workers).toHaveLength(0);
  });
});
