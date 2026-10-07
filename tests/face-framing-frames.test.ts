import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openFaceFrames } from "../src/lib/face-framing-frames";
import type { FaceFramingInput } from "../src/lib/face-framing-protocol";

const state = vi.hoisted(() => ({
  dispose: vi.fn(),
  returned: vi.fn(),
  next: vi.fn(),
  sink: vi.fn(),
  copy: vi.fn(),
  close: vi.fn(),
  constructed: vi.fn(),
  selected: vi.fn(),
  preflight: vi.fn(),
  width: 4,
  height: 2,
}));
vi.mock("../src/lib/mp4-video-preflight", () => ({
  preflightMp4Video: state.preflight,
}));
vi.mock("mediabunny", () => ({
  MP4: {},
  BlobSource: class {},
  Input: class {
    constructor() {
      state.constructed();
    }
    dispose = state.dispose;
    getVideoTracks = async () => [
      { id: 3 },
      {
        id: 7,
        canDecode: async () => true,
        getDisplayWidth: async () => state.width,
        getDisplayHeight: async () => state.height,
      },
    ];
  },
  VideoSampleSink: class {
    constructor(track: unknown) {
      state.selected(track);
    }
    samplesAtTimestamps(times: number[]) {
      state.sink(times);
      return { next: state.next, return: state.returned };
    }
  },
}));
const input = (): FaceFramingInput => ({
  sourceBlob: new Blob(["MP4"]),
  start: 2,
  end: 3,
  sourceDuration: 12,
  sourceWidth: 4,
  sourceHeight: 2,
  aspect: "9:16",
  currentFocus: { x: 50, y: 50 },
});
const sample = () => ({
  displayWidth: 4,
  displayHeight: 2,
  visibleRect: { x: 0, y: 0, width: 4, height: 2 },
  timestamp: 2,
  rotation: 0,
  flip: false,
  allocationSize: () => 32,
  copyTo: state.copy,
  close: state.close,
});
beforeEach(() => {
  vi.clearAllMocks();
  state.width = 4;
  state.height = 2;
  state.preflight.mockResolvedValue({
    trackId: 7,
    timingTolerance: 0.001,
    presentation: {
      presentationStart: 0,
      presentationEnd: 12,
      compositionStart: 0,
      compositionEnd: 12,
      mediaTimeOffset: 0,
    },
  });
  state.copy.mockImplementation(async (target: Uint8ClampedArray) =>
    target.fill(40),
  );
  state.returned.mockResolvedValue({ done: true });
  vi.stubGlobal("VideoDecoder", class {});
  vi.stubGlobal("VideoFrame", class {});
  vi.stubGlobal(
    "ImageData",
    class {
      data: Uint8ClampedArray;
      constructor(
        public width: number,
        public height: number,
      ) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it("reuses source and detector pixel storage while explicitly closing every yielded sample", async () => {
  state.next.mockResolvedValue({ done: false, value: sample() });
  const source = await openFaceFrames(input(), new AbortController().signal),
    pixels = source.image.data;
  expect(state.sink).toHaveBeenCalledWith([2, 2.5, 3]);
  expect(state.selected).toHaveBeenCalledWith(
    expect.objectContaining({ id: 7 }),
  );
  await source.next();
  await source.next();
  expect(state.close).toHaveBeenCalledTimes(2);
  expect(state.copy.mock.calls[0][0]).toBe(state.copy.mock.calls[1][0]);
  expect(source.image.data).toBe(pixels);
  expect([...pixels]).toEqual(Array(32).fill(40));
  await source.close();
  await source.close();
  expect(state.returned).toHaveBeenCalledOnce();
  expect(state.dispose).toHaveBeenCalledOnce();
});

it("preflights metadata before allocating a demuxer", async () => {
  state.preflight.mockRejectedValueOnce(new Error("sample expansion limit"));
  await expect(
    openFaceFrames(input(), new AbortController().signal),
  ).rejects.toThrow("sample expansion");
  expect(state.constructed).not.toHaveBeenCalled();
});

it.each([
  {
    presentationStart: 1,
    compositionStart: 0,
    compositionEnd: 12,
    mediaTimeOffset: 1,
    presentationEnd: 13,
  },
  {
    presentationStart: 0,
    compositionStart: 0,
    compositionEnd: 12,
    mediaTimeOffset: 0,
    presentationEnd: 4,
  },
  {
    presentationStart: 0,
    compositionStart: 0,
    compositionEnd: 2.5,
    mediaTimeOffset: 0,
    presentationEnd: 2.5,
  },
])(
  "rejects shifted, shortened or out-of-range video timing before decoding: %j",
  async (presentation) => {
    state.preflight.mockResolvedValueOnce({
      trackId: 7,
      timingTolerance: 0.001,
      presentation,
    });
    await expect(
      openFaceFrames(input(), new AbortController().signal),
    ).rejects.toThrow("video timing");
    expect(state.constructed).not.toHaveBeenCalled();
  },
);

it("keeps ordinary B-frame offsets in the demuxer without shifting requested source times twice", async () => {
  state.preflight.mockResolvedValueOnce({
    trackId: 7,
    timingTolerance: 0.001,
    presentation: {
      presentationStart: 0,
      presentationEnd: 12,
      compositionStart: 0.1666667,
      compositionEnd: 12.1666667,
      mediaTimeOffset: -0.1666667,
    },
  });
  const source = await openFaceFrames(input(), new AbortController().signal);
  expect(state.sink).toHaveBeenCalledWith([2, 2.5, 3]);
  await source.close();
});

it("closes an owned sample when pixel copy throws", async () => {
  state.next.mockResolvedValue({ done: false, value: sample() });
  state.copy.mockRejectedValueOnce(Error("copy failed"));
  const source = await openFaceFrames(input(), new AbortController().signal);
  await expect(source.next()).rejects.toThrow("copy failed");
  expect(state.close).toHaveBeenCalledOnce();
  await source.close();
  expect(state.dispose).toHaveBeenCalledOnce();
});

it("closes a late sample returned after cancellation instead of copying or publishing it", async () => {
  let resolve!: (value: unknown) => void;
  state.next.mockImplementationOnce(
    () =>
      new Promise((yes) => {
        resolve = yes;
      }),
  );
  const controller = new AbortController(),
    source = await openFaceFrames(input(), controller.signal);
  const pending = source.next(),
    rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  resolve({ done: false, value: sample() });
  await rejected;
  expect(state.close).toHaveBeenCalledOnce();
  expect(state.copy).not.toHaveBeenCalled();
  await source.close();
  expect(state.returned).toHaveBeenCalledOnce();
});

it("waits for an in-flight pixel copy, then closes the sample on abort", async () => {
  let finish!: () => void;
  state.next.mockResolvedValueOnce({ done: false, value: sample() });
  state.copy.mockImplementationOnce(
    () =>
      new Promise<void>((yes) => {
        finish = yes;
      }),
  );
  const controller = new AbortController(),
    source = await openFaceFrames(input(), controller.signal),
    pending = source.next();
  await Promise.resolve();
  controller.abort();
  expect(state.close).not.toHaveBeenCalled();
  const rejected = expect(pending).rejects.toMatchObject({
    name: "AbortError",
  });
  finish();
  await rejected;
  expect(state.close).toHaveBeenCalledOnce();
  await source.close();
});

it("disposes preflight failures and rejects changed source dimensions", async () => {
  state.width = 5;
  await expect(
    openFaceFrames(input(), new AbortController().signal),
  ).rejects.toThrow("dimensions changed");
  expect(state.dispose).toHaveBeenCalledOnce();
  expect(state.sink).not.toHaveBeenCalled();
});

it("represents a missing endpoint separately and closes invalid or future samples", async () => {
  state.next.mockResolvedValueOnce({ done: false, value: null });
  const source = await openFaceFrames(input(), new AbortController().signal);
  expect(await source.next()).toEqual({ time: 2, missing: true });
  state.next.mockResolvedValueOnce({
    done: false,
    value: { ...sample(), timestamp: 3 },
  });
  await expect(source.next()).rejects.toThrow("source time");
  expect(state.close).toHaveBeenCalledOnce();
  await source.close();
});
