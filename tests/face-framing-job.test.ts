import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  runFaceFramingJob,
  type FaceFramingJobOptions,
} from "../src/lib/face-framing-job";
import {
  buildFaceFramingResult,
  faceSampleTimes,
} from "../src/lib/face-framing";
import type {
  FaceFramingRequest,
  FaceFramingResponse,
} from "../src/lib/face-framing-protocol";

type WithoutJobId<T> = T extends unknown ? Omit<T, "jobId"> : never;
class FakeWorker {
  static workers: FakeWorker[] = [];
  onmessage: ((event: { data: FaceFramingResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  requests: FaceFramingRequest[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.workers.push(this);
  }
  postMessage(message: FaceFramingRequest) {
    this.requests.push(message);
  }
  get jobId() {
    return this.requests[0].jobId;
  }
  emit(message: WithoutJobId<FaceFramingResponse>, jobId = this.jobId) {
    this.onmessage?.({ data: { ...message, jobId } as FaceFramingResponse });
  }
}
function options(): FaceFramingJobOptions {
  return {
    sourceBlob: new Blob(["video"]),
    sourceDuration: 12,
    sourceWidth: 960,
    sourceHeight: 540,
    start: 2,
    end: 5,
    aspect: "9:16",
    currentFocus: { x: 50, y: 50 },
    signal: new AbortController().signal,
    onProgress: vi.fn(),
  };
}
function start() {
  const controller = new AbortController(),
    input = { ...options(), signal: controller.signal };
  const promise = runFaceFramingJob(input);
  const result = buildFaceFramingResult(
    faceSampleTimes(2, 5).map((time) => ({ time, faces: [] })),
    input,
  );
  return {
    controller,
    input,
    promise,
    result,
    worker: FakeWorker.workers.at(-1)!,
  };
}
beforeEach(() => {
  FakeWorker.workers = [];
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("sends one captured source request and releases its worker after valid completion", async () => {
  const job = start(),
    read = vi.spyOn(job.input.sourceBlob, "arrayBuffer");
  job.input.currentFocus.x = 99;
  expect(job.worker.requests[0]).toMatchObject({
    type: "analyze",
    input: { currentFocus: { x: 50 }, sourceBlob: job.input.sourceBlob },
  });
  job.worker.emit({ type: "complete", result: job.result });
  expect(await job.promise).toEqual(job.result);
  expect(read).not.toHaveBeenCalled();
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  expect(job.worker.onmessage).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("settles cancellation immediately, rejects late writes, and terminates after a bounded grace", async () => {
  const job = start(),
    queued = job.worker.onmessage!;
  const rejected = expect(job.promise).rejects.toMatchObject({
    name: "AbortError",
  });
  job.controller.abort();
  await rejected;
  expect(job.worker.requests.at(-1)).toEqual({
    type: "abort",
    jobId: job.worker.jobId,
  });
  expect(job.worker.terminate).not.toHaveBeenCalled();
  queued({
    data: {
      type: "progress",
      jobId: job.worker.jobId,
      progress: { stage: "analyzing", completed: 1, total: 7 },
    },
  });
  expect(job.input.onProgress).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  queued({
    data: { type: "complete", jobId: job.worker.jobId, result: job.result },
  });
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("finishes an acknowledged cooperative abort early and lets a new job proceed independently", async () => {
  const first = start();
  const rejected = expect(first.promise).rejects.toMatchObject({
    name: "AbortError",
  });
  first.controller.abort();
  await rejected;
  const second = start();
  second.worker.emit(
    { type: "complete", result: first.result },
    first.worker.jobId,
  );
  expect(second.worker.terminate).not.toHaveBeenCalled();
  first.worker.emit({ type: "aborted" });
  expect(first.worker.terminate).toHaveBeenCalledOnce();
  second.worker.emit({ type: "complete", result: second.result });
  await expect(second.promise).resolves.toEqual(second.result);
  await vi.runAllTimersAsync();
  expect(first.worker.terminate).toHaveBeenCalledOnce();
});

it("ignores foreign IDs and queued events after natural completion", async () => {
  const job = start(),
    queued = job.worker.onmessage!,
    failed = job.worker.onerror!;
  job.worker.emit({ type: "error", message: "foreign" }, "foreign");
  job.worker.emit({ type: "complete", result: job.result });
  await job.promise;
  queued({ data: { type: "error", message: "late", jobId: job.worker.jobId } });
  failed();
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  expect(job.input.onProgress).not.toHaveBeenCalled();
});

it.each(["load", "frame"] as const)(
  "bounds %s stalls and releases all callbacks",
  async (stage) => {
    const job = start(),
      rejected = expect(job.promise).rejects.toThrow("stopped responding");
    if (stage === "frame")
      job.worker.emit({
        type: "progress",
        progress: { stage: "analyzing", completed: 1, total: 7 },
      });
    await vi.advanceTimersByTimeAsync(stage === "load" ? 60_000 : 20_000);
    await rejected;
    expect(job.worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it.each([
  "reported",
  "worker",
  "message",
  "bad-result",
  "bad-progress",
  "callback",
] as const)("cleans up a %s failure", async (kind) => {
  const job = start(),
    rejected = expect(job.promise).rejects.toThrow();
  if (kind === "reported")
    job.worker.emit({ type: "error", message: "decoder failed" });
  if (kind === "worker") job.worker.onerror?.();
  if (kind === "message") job.worker.onmessageerror?.();
  if (kind === "bad-result")
    job.worker.emit({
      type: "complete",
      result: { ...job.result, sampledFrames: 999 },
    });
  if (kind === "bad-progress")
    job.worker.emit({
      type: "progress",
      progress: { stage: "analyzing", completed: -1, total: 7 },
    });
  if (kind === "callback") {
    vi.mocked(job.input.onProgress!).mockImplementation(() => {
      throw Error("consumer");
    });
    job.worker.emit({
      type: "progress",
      progress: { stage: "loading", completed: 0, total: 7 },
    });
  }
  await rejected;
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("handles initial post and abort-post failures without leaked workers", async () => {
  const post = vi
    .spyOn(FakeWorker.prototype, "postMessage")
    .mockImplementationOnce(() => {
      throw Error("clone failed");
    });
  const failed = start();
  await expect(failed.promise).rejects.toThrow("clone failed");
  expect(failed.worker.terminate).toHaveBeenCalledOnce();
  post.mockRestore();
  const job = start(),
    rejected = expect(job.promise).rejects.toMatchObject({
      name: "AbortError",
    });
  vi.spyOn(job.worker, "postMessage").mockImplementation(() => {
    throw Error("abort clone");
  });
  job.controller.abort();
  await rejected;
  expect(job.worker.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects invalid or already-aborted inputs before creating a worker", async () => {
  const input = options();
  await expect(runFaceFramingJob({ ...input, end: 100 })).rejects.toThrow();
  await expect(
    runFaceFramingJob({ ...input, signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(FakeWorker.workers).toHaveLength(0);
});
