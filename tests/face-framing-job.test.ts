import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findFaces } from "../src/lib/face-framing-job";
import type {
  FaceFramingRequest,
  FaceFramingResponse,
} from "../src/lib/face-framing-protocol";
import type { SeenStretch } from "../src/lib/face-scan";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: FaceFramingResponse }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  requests: FaceFramingRequest[] = [];
  terminate = vi.fn();
  constructor(
    public url: URL,
    public options: WorkerOptions,
  ) {
    FakeWorker.all.push(this);
  }
  postMessage(message: FaceFramingRequest) {
    this.requests.push(message);
  }
  send(...messages: FaceFramingResponse[]) {
    for (const data of messages) this.onmessage?.({ data });
  }
}

const input = {
  source: new Blob(["video"]),
  width: 1920,
  height: 1080,
  stretches: [
    { first: 0, last: 2 },
    { first: 10, last: 11 },
  ],
};
const seen = (index: number): SeenStretch => ({
  ...input.stretches[index],
  looks: [],
  cuts: [],
});

function start(signal?: AbortSignal) {
  const controller = new AbortController();
  const onProgress = vi.fn();
  const onSeen = vi.fn();
  const done = findFaces(input, {
    signal: signal ?? controller.signal,
    onProgress,
    onSeen,
  });
  return {
    controller,
    onProgress,
    onSeen,
    done,
    worker: FakeWorker.all.at(-1)!,
  };
}

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a search for faces", () => {
  it("hands on what was seen as soon as a stretch is through", async () => {
    const { worker, onProgress, onSeen, done } = start();
    expect(worker.options).toEqual({
      type: "module",
      name: "cliprune-face-framing",
    });
    expect(worker.requests).toEqual([{ type: "look", input }]);
    expect(onProgress).toHaveBeenLastCalledWith({
      stage: "loading",
      done: 0,
      total: 5,
    });
    worker.send({ type: "ready" });
    expect(onProgress).toHaveBeenLastCalledWith({
      stage: "looking",
      done: 0,
      total: 5,
    });
    worker.send({ type: "looked" }, { type: "looked" }, { type: "looked" });
    expect(onProgress).toHaveBeenLastCalledWith({
      stage: "looking",
      done: 3,
      total: 5,
    });
    worker.send({ type: "seen", stretch: seen(0) });
    expect(onSeen).toHaveBeenCalledExactlyOnceWith(seen(0));
    worker.send(
      { type: "looked" },
      { type: "looked" },
      { type: "seen", stretch: seen(1) },
      { type: "done" },
    );
    await expect(done).resolves.toBeUndefined();
    expect(onSeen).toHaveBeenCalledTimes(2);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.onmessage).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops at once, but lets the worker close what it has open", async () => {
    const { controller, worker, onProgress, onSeen, done } = start();
    worker.send({ type: "ready" });
    const late = worker.onmessage!;
    const stopped = expect(done).rejects.toMatchObject({ name: "AbortError" });
    onProgress.mockClear();
    controller.abort();
    // This one was on its way already.
    late({ data: { type: "seen", stretch: seen(0) } });
    late({ data: { type: "looked" } });
    await stopped;
    expect(onSeen).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
    expect(worker.requests.at(-1)).toEqual({ type: "stop" });
    expect(worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not even start when it was called off before", async () => {
    await expect(start(AbortSignal.abort()).done).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(FakeWorker.all).toHaveLength(0);
  });

  it.each<[string, (worker: FakeWorker) => void, RegExp]>([
    [
      "says what is wrong",
      (worker) => worker.send({ type: "failed", message: "No pictures." }),
      /^No pictures\.$/,
    ],
    ["cannot load", (worker) => worker.onerror!(), /could not load/],
    [
      "sends something broken",
      (worker) => worker.onmessageerror!(),
      /could not be read/,
    ],
    [
      "sees something else than it should",
      (worker) => worker.send({ type: "seen", stretch: seen(1) }),
      /could not be read/,
    ],
    [
      "leaves something out",
      (worker) =>
        worker.send({ type: "seen", stretch: seen(0) }, { type: "done" }),
      /was not looked at/,
    ],
  ])("fails when the worker %s", async (_, act, message) => {
    const { worker, done } = start();
    const failed = expect(done).rejects.toThrow(message);
    act(worker);
    await failed;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not wait forever for models, or for the next look", async () => {
    const loading = start();
    const slow = expect(loading.done).rejects.toThrow(/stopped responding/);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(loading.worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await slow;
    expect(loading.worker.terminate).toHaveBeenCalledOnce();

    const { worker, done } = start();
    worker.send({ type: "ready" });
    // Every look starts the clock again.
    for (let look = 0; look < 3; look++) {
      await vi.advanceTimersByTimeAsync(15_000);
      worker.send({ type: "looked" });
    }
    expect(worker.terminate).not.toHaveBeenCalled();
    const stuck = expect(done).rejects.toThrow(/stopped responding/);
    await vi.advanceTimersByTimeAsync(20_000);
    await stuck;
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("says so in a browser without workers", async () => {
    vi.stubGlobal("Worker", undefined);
    await expect(
      findFaces(input, {
        signal: new AbortController().signal,
        onSeen: vi.fn(),
      }),
    ).rejects.toThrow(/cannot look for faces/);
  });
});
