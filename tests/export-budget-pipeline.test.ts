import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  native: vi.fn(),
  convert: vi.fn(),
  fixDuration: vi.fn(),
  recorderBytes: 4,
  recorderStarts: 0,
  /** What the recorder was told, and how far the video was then. */
  recorderSteps: [] as string[],
  /** Pictures that are shown before the video really moves. */
  stillFrames: 0,
  recorderOptions: {} as MediaRecorderOptions,
  recordedMime: "video/mp4",
  stoppedTracks: vi.fn(),
  closedAudio: vi.fn(),
}));
vi.mock("../src/lib/export-webcodecs", () => ({
  exportWithWebCodecs: state.native,
}));
vi.mock("../src/lib/transcode", () => ({ toMp4: state.convert }));
vi.mock("../src/lib/render", () => ({ drawFrame: vi.fn() }));
vi.mock("fix-webm-duration", () => ({ default: state.fixDuration }));

import { exportClip } from "../src/lib/export";
import { createProject } from "../src/lib/types";

class Video extends EventTarget {
  static last: Video | undefined;
  constructor() {
    super();
    Video.last = this;
  }
  currentTime = 0;
  ended = false;
  set src(_value: string) {
    queueMicrotask(() => this.dispatchEvent(new Event("loadeddata")));
  }
  play = async () => {
    if (!state.stillFrames) this.currentTime = 1;
  };
  pause() {}
  removeAttribute() {}
  load() {}
}

beforeEach(() => {
  vi.clearAllMocks();
  state.native.mockResolvedValue({
    blob: new Blob(["four"]),
    extension: "mp4",
    width: 720,
    height: 1280,
  });
  state.convert.mockResolvedValue(new Blob(["mp4"]));
  state.fixDuration.mockImplementation(async (blob: Blob) => blob);
  state.recorderBytes = 4;
  state.recorderStarts = 0;
  state.recorderSteps = [];
  state.stillFrames = 0;
  state.recordedMime = "video/mp4";
  const stream = {
    getTracks: () => [{ stop: state.stoppedTracks }],
    addTrack: vi.fn(),
  };
  const document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    createElement: (tag: string) =>
      tag === "video"
        ? new Video()
        : {
            width: 0,
            height: 0,
            getContext: () => ({}),
            captureStream: () => stream,
          },
  });
  vi.stubGlobal("document", document);
  vi.stubGlobal(
    "AudioContext",
    class {
      createMediaElementSource() {
        return { connect() {} };
      }
      createMediaStreamDestination() {
        return { stream: { getAudioTracks: () => [] } };
      }
      resume = async () => {};
      close = state.closedAudio;
    },
  );
  vi.stubGlobal(
    "MediaRecorder",
    class {
      static isTypeSupported(mime: string) {
        return mime.startsWith(state.recordedMime);
      }
      constructor(_stream: unknown, options: MediaRecorderOptions) {
        state.recorderOptions = options;
      }
      state = "inactive";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      onerror?: () => void;
      step(name: string, next: string) {
        state.recorderSteps.push(`${name} at ${Video.last?.currentTime}`);
        this.state = next;
      }
      pause() {
        this.step("pause", "paused");
      }
      resume() {
        this.step("resume", "recording");
      }
      start() {
        state.recorderStarts++;
        this.step("start", "recording");
        queueMicrotask(() =>
          this.ondataavailable?.({
            data: new Blob([new Uint8Array(state.recorderBytes)]),
          }),
        );
      }
      stop() {
        this.step("stop", "inactive");
        queueMicrotask(() => this.onstop?.());
      }
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    if (state.stillFrames && !--state.stillFrames) Video.last!.currentTime = 1;
    queueMicrotask(callback);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

function run(
  maxOutputBytes?: number,
  engine: "auto" | "capture" = "auto",
  format: "mp4" | "webm" = "mp4",
  seconds = 1,
) {
  const project = createProject("Budget", seconds, "video.mp4", 320, 180);
  return exportClip(
    project,
    { id: "clip", title: "Clip", start: 0, end: seconds },
    "blob:source",
    vi.fn(),
    new AbortController().signal,
    format,
    vi.fn(),
    720,
    new Blob(["source"]),
    engine,
    { maxOutputBytes },
  );
}

describe("batch size limits through export pipelines", () => {
  it("passes remaining bytes into native rendering", async () => {
    expect(await (await run(17)).blob.text()).toBe("four");
    expect(state.native).toHaveBeenCalledWith(
      expect.objectContaining({ maxOutputBytes: 17 }),
    );
    expect(state.convert).not.toHaveBeenCalled();
  });
  it("leaves the encoder its own ceiling for standalone exports", async () => {
    await run();
    expect(state.native.mock.calls[0][0].maxOutputBytes).toBeUndefined();
  });
  it("applies the remaining limit when Automatic falls back to capture", async () => {
    state.native.mockResolvedValueOnce(null);
    state.recorderBytes = 6;
    await expect(run(5)).rejects.toMatchObject({
      name: "ExportSizeLimitError",
      limitBytes: 5,
    });
    expect(state.recorderStarts).toBe(1);
    expect(state.stoppedTracks).toHaveBeenCalled();
    expect(state.closedAudio).toHaveBeenCalledOnce();
    expect(state.convert).not.toHaveBeenCalled();
  });
  it("allows an exact capture fit and checks bytes added while fixing WebM duration", async () => {
    expect((await run(4, "capture")).blob.size).toBe(4);
    state.recordedMime = "video/webm";
    state.fixDuration.mockResolvedValueOnce(new Blob(["extra"]));
    await expect(run(4, "capture", "webm")).rejects.toMatchObject({
      limitBytes: 4,
    });
  });
  it("passes the same remaining budget into Compatibility MP4 conversion", async () => {
    state.recordedMime = "video/webm";
    await run(17, "capture");
    expect(state.convert).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.any(Function),
      expect.any(AbortSignal),
      { seconds: 1, maxBitrate: 1_000_000, maxOutputBytes: 17 },
    );
  });
  it("retains the300MiB Compatibility conversion ceiling for standalone exports", async () => {
    state.recordedMime = "video/webm";
    await run(undefined, "capture");
    expect(state.convert.mock.calls[0][3].maxOutputBytes).toBe(
      300 * 1024 * 1024,
    );
  });
  it("encodes long clips directly, but does not record them in real time", async () => {
    await run(undefined, "auto", "mp4", 1_800);
    expect(state.native).toHaveBeenCalledOnce();
    await expect(run(undefined, "auto", "mp4", 1_801)).rejects.toThrow(
      "up to 30 minutes long at 720p",
    );
    expect(state.native).toHaveBeenCalledOnce();

    await expect(run(undefined, "capture", "mp4", 601)).rejects.toThrow(
      "recorded while it plays, which works up to 10 minutes",
    );
    state.native.mockResolvedValueOnce(null);
    await expect(run(undefined, "auto", "mp4", 601)).rejects.toThrow(
      "recorded while it plays, which works up to 10 minutes",
    );
    expect(state.recorderStarts).toBe(0);
  });
  it("records nothing before the video moves or after the clip ends", async () => {
    state.recordedMime = "video/webm";
    state.stillFrames = 5;
    await run(undefined, "capture");
    expect(state.recorderSteps).toEqual([
      "start at 0",
      "pause at 0",
      "resume at 1",
      "stop at 1",
    ]);
    // What the recorder still caught until it stopped is left out.
    expect(state.convert.mock.calls[0][3].seconds).toBe(1);
  });
  it("gives a recording the bit rate that fits into its limit", async () => {
    await run(undefined, "capture");
    expect(state.recorderOptions.videoBitsPerSecond).toBe(6_000_000);
    state.recordedMime = "video/webm";
    // Four megabits for this second, less some room and what the sound takes.
    await run(500_000, "capture");
    expect(state.recorderOptions.videoBitsPerSecond).toBe(3_408_000);
    expect(state.convert).toHaveBeenLastCalledWith(
      expect.any(Blob),
      expect.any(Function),
      expect.any(AbortSignal),
      expect.objectContaining({ maxBitrate: 3_408_000 }),
    );
  });
  it("refuses invalid budgets before starting either pipeline", async () => {
    await expect(run(0)).rejects.toThrow("positive whole byte");
    expect(state.native).not.toHaveBeenCalled();
    expect(state.recorderStarts).toBe(0);
  });
});
