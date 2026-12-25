import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  listen,
  listenToClip,
  UnreadableSoundError,
  type ListenRequest,
  type ListenResponse,
} from "@/lib/listen";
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

  it("says that a long video cannot be read, without loading it", async () => {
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
      await expect(work).rejects.toThrow(UnreadableSoundError);
    }
    expect(state.prepare).not.toHaveBeenCalled();
  });

  it("says so when nothing can decode the audio, unless somebody left", async () => {
    state.prepare.mockRejectedValue(new Error("EncodingError"));
    const { work } = start();
    reply({ type: "failed", message: "Unknown format.", untimed: false });
    await expect(work).rejects.toThrow(UnreadableSoundError);
    await expect(work).rejects.toThrow("This browser cannot read this sound.");
    const left = start(new Blob(["other"]));
    state.prepare.mockImplementation(async () => {
      left.controller.abort();
      throw new Error("EncodingError");
    });
    reply({ type: "failed", message: "Unknown format.", untimed: false });
    await expect(left.work).rejects.toThrow(/abort/);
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

describe("listening to a clip", () => {
  const clip = {
    ...{ start: 10, end: 20, speed: 1.5 },
    cuts: [{ kind: "manual" as const, start: 12, end: 15 }],
  };
  const start = (blob = source) =>
    listenToClip(blob, clip, {
      duration: 60,
      signal: new AbortController().signal,
    });

  it("hears only what is seen of the source", async () => {
    const work = start();
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({
      source,
      duration: 60,
      excerpt: {
        duration: 7,
        stretches: [
          { start: 0, end: 2, from: { start: 10, end: 12 } },
          { start: 2, end: 7, from: { start: 15, end: 20 } },
        ],
      },
    });
    reply({ type: "heard", waveform });
    const heard = await work;
    expect(heard.waveform).toBe(waveform);
    // The clip is all of that, as long as it is in the end.
    expect(heard.range).toEqual({ start: 0, end: 7, speed: 1.5 });
    // Nobody else takes that for the whole source.
    void listen(source, {
      duration: 60,
      signal: new AbortController().signal,
    });
    expect(Worker).toHaveBeenCalledTimes(2);
  });
  it("does the same with what only Web Audio can read", async () => {
    // It gets louder every second.
    const all = Float32Array.from(
      { length: 60 * 16_000 },
      (_, at) => Math.floor(at / 16_000) / 100,
    );
    state.prepare.mockResolvedValue(all);
    const work = start();
    reply({ type: "failed", message: "Unknown format.", untimed: false });
    const { peaks, duration } = (await work).waveform;
    expect(duration).toBe(7);
    const second = (time: number) => peaks[Math.floor((time / 7) * 1200)] * 19;
    expect(second(0.5)).toBeCloseTo(10, 1);
    expect(second(1.5)).toBeCloseTo(11, 1);
    expect(second(2.5)).toBeCloseTo(15, 1);
    expect(second(6.5)).toBeCloseTo(19, 1);
  });
});
