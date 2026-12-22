import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const drawn = vi.hoisted(() => [] as number[]);
const sound = vi.hoisted(() => ({ load: vi.fn(), stage: vi.fn() }));
vi.mock("../src/lib/noise-node", () => ({ loadNoiseRemover: sound.load }));
vi.mock("../src/lib/sound-stage", () => ({ createSoundStage: sound.stage }));
vi.mock("../src/lib/render", () => ({
  drawFrame: (...[, , , time]: [unknown, unknown, unknown, number]) =>
    void drawn.push(time),
}));
vi.mock("fix-webm-duration", () => ({ default: async (blob: Blob) => blob }));

import { WAITING_FOR_TAB } from "../src/lib/export-stages";
import { recordClip } from "../src/lib/record-clip";
import type { SoundMix } from "../src/lib/sound-mix";
import { createProject, type Clip } from "../src/lib/types";

/** What the recorder, the video and the sound were told, in order. */
let steps: string[];
let video: FakeVideo | undefined;
let frames: Map<number, () => void>;
let page: EventTarget & { visibilityState: string };

class FakeVideo extends EventTarget {
  currentTime = 0;
  ended = false;
  playbackRate = 1;
  set src(_: string) {
    queueMicrotask(() => this.dispatchEvent(new Event("loadeddata")));
  }
  play = async () => void steps.push("play");
  pause = () => void steps.push("rest");
  removeAttribute() {}
  load() {}
}
/** Paints what is due, with the video at this time. */
function paint(time: number) {
  if (video) video.currentTime = time;
  const due = [...frames.values()];
  frames.clear();
  for (const run of due) run();
}
const see = (visibilityState: "visible" | "hidden") => {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
};
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  steps = [];
  sound.load.mockImplementation(async () => {
    await Promise.resolve();
    steps.push("remover");
  });
  sound.stage.mockImplementation(() => ({
    set: () => steps.push("mix"),
    cue() {},
    follow() {},
    close() {},
  }));
  drawn.length = 0;
  frames = new Map();
  video = undefined;
  const stream = { getTracks: () => [], addTrack() {} };
  page = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    createElement: (tag: string) =>
      tag === "video"
        ? (video = new FakeVideo())
        : { getContext: () => ({}), captureStream: () => stream },
  });
  vi.stubGlobal("document", page);
  vi.stubGlobal(
    "AudioContext",
    class {
      createMediaElementSource = () => ({ connect() {} });
      createMediaStreamDestination = () => ({
        stream: { getAudioTracks: () => [] },
      });
      resume = async () => void steps.push("sound on");
      suspend = async () => void steps.push("sound off");
      close = async () => {};
    },
  );
  vi.stubGlobal(
    "MediaRecorder",
    class {
      static isTypeSupported = (mime: string) => mime.startsWith("video/webm");
      state = "inactive";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      become(state: string, step: string) {
        this.state = state;
        steps.push(step);
      }
      start = () => this.become("recording", "record");
      pause = () => this.become("paused", "hold");
      resume = () => this.become("recording", "go on");
      stop = () => {
        this.become("inactive", "stop");
        this.ondataavailable?.({ data: new Blob(["video"]) });
        queueMicrotask(() => this.onstop?.());
      };
    },
  );
  let number = 0;
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    frames.set(++number, run);
    return number;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

const clip: Clip = { id: "clip", title: "Clip", start: 0, end: 4 };
function record(
  own: Partial<Clip> = {},
  sourceUrl?: string,
  mix?: Partial<SoundMix>,
) {
  const controller = new AbortController();
  const onStage = vi.fn();
  const onProgress = vi.fn();
  const result = recordClip({
    project: createProject("Recording", 60, "video.mp4", 320, 180),
    clip: { ...clip, ...own },
    sourceUrl,
    sound: mix && {
      mix: {
        duration: 4,
        voice: new Float32Array(2),
        mono: false,
        limited: false,
        ...mix,
      },
    },
    width: 720,
    height: 1280,
    format: "webm",
    resolution: 720,
    maxBytes: 1_000_000,
    prepareFrame: () => undefined,
    onProgress,
    onStage,
    signal: controller.signal,
  });
  void result.catch(() => {});
  return { result, controller, onStage, onProgress };
}

describe("recording a clip while it plays", () => {
  it("rests while its tab is hidden, and goes on where it was", async () => {
    const { result, onStage } = record({}, "blob:video");
    await settle();
    paint(0.5);
    paint(1);
    see("hidden");
    await settle();
    expect(steps.slice(-3)).toEqual(["hold", "rest", "sound off"]);
    expect(onStage).toHaveBeenLastCalledWith(WAITING_FOR_TAB);
    // Even if a browser still painted, there would be nothing to record.
    const before = drawn.length;
    paint(1);
    expect(drawn).toHaveLength(before);

    see("visible");
    await settle();
    expect(steps.slice(-2)).toEqual(["sound on", "play"]);
    // The picture has not moved yet, so neither may the recording.
    paint(1);
    expect(steps.at(-1)).toBe("play");
    paint(1.02);
    expect(steps.at(-1)).toBe("go on");
    paint(4);
    expect((await result).size).toBe(5);
    expect(drawn).toEqual([0, 0.5, 1, 1, 1.02, 4]);
    expect(steps.filter((step) => step === "stop")).toHaveLength(1);
  });
  it("waits before it begins, if nobody is there", async () => {
    see("hidden");
    const { result, onStage } = record({}, "blob:video");
    await settle();
    expect(video).toBeUndefined();
    expect(onStage).toHaveBeenLastCalledWith(WAITING_FOR_TAB);
    see("visible");
    await settle();
    paint(4);
    await result;
  });
  it("jumps over a cut although the tab is hidden just then", async () => {
    const cuts: Clip["cuts"] = [{ start: 1, end: 3, kind: "manual" }];
    const { result } = record({ cuts }, "blob:video");
    await settle();
    paint(0.5);
    paint(1.1);
    expect(video!.currentTime).toBe(3);
    see("hidden");
    await settle();
    video!.dispatchEvent(new Event("seeked"));
    await settle();
    expect(steps.at(-1)).toBe("sound off");
    expect(frames.size).toBe(0);
    see("visible");
    await settle();
    expect(frames.size).toBe(1);
    paint(3.04);
    expect(steps.at(-1)).toBe("go on");
    paint(4);
    await result;
    expect(drawn).toEqual([0, 0.5, 3.04, 4]);
  });
  it("can be cancelled while it waits", async () => {
    const { result, controller } = record({}, "blob:video");
    await settle();
    paint(1);
    see("hidden");
    await settle();
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    steps.length = 0;
    see("visible");
    await settle();
    expect(steps).not.toContain("play");
    expect(steps).not.toContain("go on");
    expect(frames.size).toBe(0);
  });
  it("plays as fast as the clip, and lets the recorder have less", async () => {
    const { result, onProgress } = record({ speed: 2 }, "blob:video");
    await settle();
    expect(video!.playbackRate).toBe(2);
    paint(1);
    expect(onProgress).toHaveBeenLastCalledWith(0.25);
    paint(4);
    await result;
  });
  it("is ready to remove noise before anything is recorded", async () => {
    const { result } = record({}, "blob:video", { noise: "remove" });
    await vi.waitFor(() => expect(steps).toContain("play"));
    const order = ["remover", "mix", "record"].map((step) =>
      steps.indexOf(step),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThanOrEqual(0);
    await settle();
    paint(4);
    await result;

    steps.length = 0;
    const plain = record({}, "blob:video", {});
    await vi.waitFor(() => expect(steps).toContain("play"));
    expect(steps).not.toContain("remover");
    await settle();
    paint(4);
    await plain.result;
  });

  it("does not record noise that it cannot remove", async () => {
    sound.load.mockRejectedValue(new Error("No such thing"));
    const { result } = record({}, "blob:video", { noise: "reduce" });
    await expect(result).rejects.toThrow(
      "cannot remove noise while it records",
    );
    expect(steps).not.toContain("record");
  });

  it("stops the clock of the sample while nobody sees it", async () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const { result, onProgress } = record();
      await settle();
      now = 1_000;
      paint(0);
      expect(onProgress).toHaveBeenLastCalledWith(0.25);
      see("hidden");
      await settle();
      now = 61_000;
      see("visible");
      await settle();
      now = 61_100;
      paint(0);
      expect(drawn.at(-1)).toBeCloseTo(1.1, 6);
      now = 64_100;
      paint(0);
      await result;
    } finally {
      vi.restoreAllMocks();
    }
  });
});
