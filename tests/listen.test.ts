import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen, type ListenRequest, type ListenResponse } from "@/lib/listen";
import { MAX_AUDIO_PREPARATION_BYTES } from "@/lib/audio-preparation";
import { NoAudioError } from "@/lib/no-audio-error";

const state = vi.hoisted(() => ({ prepare: vi.fn() }));
vi.mock("../src/lib/audio-preparation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/audio-preparation")>()),
  prepareAudioSamples: state.prepare,
}));

let worker: {
  onmessage: ((event: { data: ListenResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage: ReturnType<typeof vi.fn<(request: ListenRequest) => void>>;
  terminate: ReturnType<typeof vi.fn>;
};
const reply = (data: ListenResponse) => worker.onmessage!({ data });
const waveform = {
  peaks: [0, 1],
  duration: 2,
  quiet: [[0, 1]] as [number, number][],
};
let source: Blob;

beforeEach(() => {
  source = new Blob(["video"]);
  state.prepare.mockReset().mockResolvedValue(new Float32Array(32_000));
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      worker = {
        onmessage: null,
        onerror: null,
        postMessage: vi.fn(),
        terminate: vi.fn(),
      };
      return worker;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

function start(blob = source, duration = 2) {
  const controller = new AbortController();
  const onProgress = vi.fn();
  const work = listen(blob, {
    duration,
    signal: controller.signal,
    onProgress,
  });
  return { controller, onProgress, work };
}

describe("listening to a source", () => {
  it("reports progress, then what was heard, and ends its worker", async () => {
    const { work, onProgress } = start();
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({
      source,
      duration: 2,
    });
    reply({ type: "progress", share: 0.5 });
    expect(onProgress).toHaveBeenLastCalledWith(0.5);
    reply({ type: "heard", waveform });
    await expect(work).resolves.toBe(waveform);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(state.prepare).not.toHaveBeenCalled();
  });

  it("falls back to Web Audio, trusting silences only when timing is exact", async () => {
    const exact = start();
    reply({ type: "failed", message: "Unknown format.", untimed: false });
    expect((await exact.work).quiet).toEqual([]);
    const shifted = start(new Blob(["shifted"]));
    reply({ type: "failed", message: "Odd edit list.", untimed: true });
    const heard = await shifted.work;
    expect(heard.peaks).toHaveLength(1200);
    expect(heard.quiet).toBeUndefined();
    // What only has to look right does not need exact timing.
    expect(heard.levels).toHaveLength(40);
    const broken = start(new Blob(["broken"]));
    worker.onerror!();
    await expect(broken.work).resolves.toBeDefined();
    expect(state.prepare).toHaveBeenCalledTimes(3);
  });

  it("listens to a file only once, unless that did not work", async () => {
    const failed = start();
    reply({
      type: "failed",
      message: "This video has no sound.",
      untimed: true,
      silent: true,
    });
    await expect(failed.work).rejects.toThrow(NoAudioError);
    const first = start();
    reply({ type: "heard", waveform });
    await first.work;
    await expect(start().work).resolves.toBe(waveform);
    expect(Worker).toHaveBeenCalledTimes(2);
    void start(new Blob(["video"])).work;
    expect(Worker).toHaveBeenCalledTimes(3);
  });

  it("explains why a long video cannot be read, without loading it", async () => {
    const large = new Blob(["x"]);
    Object.defineProperty(large, "size", {
      value: MAX_AUDIO_PREPARATION_BYTES + 1,
    });
    for (const [blob, duration] of [
      [large, 60],
      [source, 4000],
    ] as const) {
      const { work } = start(blob, duration);
      reply({ type: "failed", message: "Unknown format.", untimed: false });
      await expect(work).rejects.toThrow(/Unknown format\. .*AAC/);
    }
    expect(state.prepare).not.toHaveBeenCalled();
  });

  it("names the way out when nothing can decode the audio", async () => {
    state.prepare.mockRejectedValue(new Error("EncodingError"));
    const { work } = start();
    reply({ type: "failed", message: "Unknown format.", untimed: false });
    await expect(work).rejects.toThrow("could not decode an audio track");
  });

  it("does not look elsewhere for sound that a video does not have", async () => {
    const { work } = start();
    reply({
      type: "failed",
      message: "This video has no sound.",
      untimed: true,
      silent: true,
    });
    await expect(work).rejects.toThrow(NoAudioError);
    expect(state.prepare).not.toHaveBeenCalled();
  });

  it("stops at once when cancelled", async () => {
    const { controller, work } = start();
    controller.abort(new Error("Source changed"));
    await expect(work).rejects.toThrow("Source changed");
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.onmessage).toBeNull();
    expect(state.prepare).not.toHaveBeenCalled();
  });
});
