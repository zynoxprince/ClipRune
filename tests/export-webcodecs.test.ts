import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  exportWithWebCodecs,
  WEBCODECS_MAX_OUTPUT_BYTES,
  type WebCodecsExportOptions,
} from "../src/lib/export-webcodecs";

type FakeSample = {
  displayWidth: number;
  displayHeight: number;
  timestamp: number;
  draw: () => void;
};
type FakeConfig = {
  video: { process: (sample: FakeSample) => unknown };
  output: { state: string; target: { buffer: ArrayBuffer | null } };
};
const state = vi.hoisted(() => ({
  audioSupported: true,
  opusSupported: true,
  audioProbes: [] as string[],
  includeAudio: true,
  discardAudio: false,
  disposed: vi.fn(),
  cancelled: vi.fn(),
  init: vi.fn(),
  encodeVideo: vi.fn(async () => true),
  execute: null as null | (() => Promise<void>),
  config: null as FakeConfig | null,
  write: null as null | ((range: { end: number }) => void),
  initialized: false,
  executing: false,
  resolveInit: null as null | (() => void),
  holdInit: false,
  firstVideoTimestamp: 0,
  videoEndTimestamp: 60,
  computeDuration: vi.fn(async () => 60),
}));

vi.mock("mediabunny", () => {
  const videoTrack = {
    canDecode: async () => true,
    getDisplayWidth: async () => 320,
    getDisplayHeight: async () => 180,
    getFirstTimestamp: async () => state.firstVideoTimestamp,
    computeDuration: state.computeDuration,
  };
  const audioTrack = {
    canDecode: async () => true,
    getNumberOfChannels: async () => 1,
  };
  return {
    ALL_FORMATS: ["file", "playlist"],
    HLS: "playlist",
    Quality: class {
      constructor(public value: unknown) {}
    },
    BlobSource: class {},
    Input: class {
      disposed = false;
      async canRead() {
        return true;
      }
      async getPrimaryVideoTrack() {
        return videoTrack;
      }
      async getPrimaryAudioTrack() {
        return state.includeAudio ? audioTrack : null;
      }
      dispose() {
        this.disposed = true;
        state.disposed();
      }
    },
    canEncodeVideo: state.encodeVideo,
    canEncodeAudio: async (codec: string) => {
      state.audioProbes.push(codec);
      return codec === "aac" ? state.audioSupported : state.opusSupported;
    },
    BufferTarget: class {
      buffer: ArrayBuffer | null = null;
      on(_event: string, callback: (range: { end: number }) => void) {
        state.write = callback;
      }
    },
    Mp4OutputFormat: class {
      constructor(public options: unknown) {}
    },
    WebMOutputFormat: class {},
    Output: class {
      state = "pending";
      constructor(public options: { target: unknown }) {}
      get target() {
        return this.options.target;
      }
      async cancel() {
        this.state = "canceled";
      }
    },
    Conversion: {
      async init(config: FakeConfig) {
        state.init(config);
        state.config = config;
        state.initialized = true;
        if (state.holdInit)
          await new Promise<void>((resolve) => {
            state.resolveInit = resolve;
          });
        return {
          state: "idle",
          isValid: true,
          utilizedTracks:
            state.includeAudio && !state.discardAudio
              ? [videoTrack, audioTrack]
              : [videoTrack],
          onProgress: undefined as undefined | ((n: number) => void),
          async cancel() {
            this.state = "canceled";
            state.cancelled();
          },
          async execute() {
            state.executing = true;
            this.state = "executing";
            if (state.execute) await state.execute();
            else {
              config.video.process({
                displayWidth: 320,
                displayHeight: 180,
                timestamp: 0.5,
                draw: vi.fn(),
              });
              this.onProgress?.(1);
              config.output.target.buffer = new ArrayBuffer(20);
            }
            this.state = "done";
            config.output.state = "finalized";
          },
        };
      },
    },
  };
});

function options(
  overrides: Partial<WebCodecsExportOptions> = {},
): WebCodecsExportOptions {
  return {
    sourceBlob: new Blob(["source"]),
    start: 10.2,
    end: 12.1,
    width: 720,
    height: 1280,
    format: "webm",
    videoBitrate: 6_000_000,
    signal: new AbortController().signal,
    renderFrame: vi.fn(),
    onProgress: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  state.audioSupported = true;
  state.opusSupported = true;
  state.audioProbes = [];
  state.includeAudio = true;
  state.discardAudio = false;
  state.execute = null;
  state.config = null;
  state.write = null;
  state.initialized = false;
  state.executing = false;
  state.holdInit = false;
  state.resolveInit = null;
  state.firstVideoTimestamp = 0;
  state.videoEndTimestamp = 60;
  vi.clearAllMocks();
  state.computeDuration.mockImplementation(async () => state.videoEndTimestamp);
  state.encodeVideo.mockResolvedValue(true);
  for (const api of [
    "VideoEncoder",
    "VideoDecoder",
    "AudioEncoder",
    "AudioDecoder",
  ])
    vi.stubGlobal(api, class {});
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ clearRect: vi.fn() }),
    }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("native export adapter contract", () => {
  it.each([
    {
      name: "a video tail ending before the requested clip",
      first: 0,
      end: 11,
    },
    { name: "an empty edit before the first video sample", first: 11, end: 60 },
    { name: "a track without a finite end timestamp", first: 0, end: Infinity },
    { name: "a track without a finite first timestamp", first: NaN, end: 60 },
    { name: "a track containing no video duration", first: 0, end: 0 },
  ])("falls back before encoding for $name", async ({ first, end }) => {
    state.firstVideoTimestamp = first;
    state.videoEndTimestamp = end;
    expect(await exportWithWebCodecs(options())).toBeNull();
    expect(state.computeDuration).toHaveBeenCalledWith({ skipLiveWait: true });
    expect(state.init).not.toHaveBeenCalled();
    expect(state.audioProbes).toEqual([]);
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("uses the actual end timestamp instead of adding an edit-list start offset", async () => {
    state.firstVideoTimestamp = 10;
    state.videoEndTimestamp = 11;
    expect(await exportWithWebCodecs(options())).toBeNull();
    expect(state.init).not.toHaveBeenCalled();
  });

  it.each([
    { name: "negative preroll timestamps", first: -0.2, end: 12.1 },
    {
      name: "an edit-list offset within the selected range",
      first: 10,
      end: 12.1,
    },
    {
      name: "one output frame of boundary rounding",
      first: 10.2 + 1 / 30,
      end: 12.1 - 1 / 30,
    },
  ])("keeps native export for $name", async ({ first, end }) => {
    state.firstVideoTimestamp = first;
    state.videoEndTimestamp = end;
    expect(await exportWithWebCodecs(options())).toMatchObject({
      extension: "webm",
      requiresAudioConversion: false,
    });
    expect(state.init).toHaveBeenCalledOnce();
  });

  it("aborts a pending coverage lookup before conversion can begin", async () => {
    let finishLookup: (end: number) => void = () => {};
    state.computeDuration.mockImplementationOnce(
      () =>
        new Promise<number>((resolve) => {
          finishLookup = resolve;
        }),
    );
    const controller = new AbortController();
    const result = exportWithWebCodecs(options({ signal: controller.signal }));
    await vi.waitFor(() =>
      expect(state.computeDuration).toHaveBeenCalledOnce(),
    );
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    finishLookup(60);
    await Promise.resolve();
    expect(state.init).not.toHaveBeenCalled();
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("renders captions in original source time and returns the selected native format", async () => {
    const request = options();
    const result = await exportWithWebCodecs(request);
    expect(result).toMatchObject({
      extension: "webm",
      width: 720,
      height: 1280,
    });
    expect(result?.blob.type).toBe("video/webm");
    expect(result?.requiresAudioConversion).toBe(false);
    expect(state.audioProbes).toEqual(["opus"]);
    expect(request.renderFrame).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      10.7,
      720,
      1280,
    );
    expect(state.init).toHaveBeenCalledWith(
      expect.objectContaining({
        copy: false,
        trim: { start: 10.2, end: 12.1 },
      }),
    );
    expect(request.onProgress).toHaveBeenNthCalledWith(1, 0.98);
    expect(request.onProgress).toHaveBeenLastCalledWith(1);
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("prefers direct AAC and does not probe the hybrid codec when AAC is supported", async () => {
    const result = await exportWithWebCodecs(options({ format: "mp4" }));
    expect(result).toMatchObject({
      extension: "mp4",
      requiresAudioConversion: false,
    });
    expect(state.audioProbes).toEqual(["aac"]);
    expect(state.init).toHaveBeenCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({ codec: "avc" }),
        audio: expect.objectContaining({ codec: "aac" }),
      }),
    );
  });

  it("marks AVC/Opus MP4 as requiring audio conversion when native AAC is unavailable", async () => {
    state.audioSupported = false;
    const result = await exportWithWebCodecs(options({ format: "mp4" }));
    expect(result).toMatchObject({
      extension: "mp4",
      requiresAudioConversion: true,
    });
    expect(result?.blob.type).toBe("video/mp4");
    expect(state.audioProbes).toEqual(["aac", "opus"]);
    expect(state.init).toHaveBeenCalledWith(
      expect.objectContaining({
        copy: false,
        trim: { start: 10.2, end: 12.1 },
        video: expect.objectContaining({ codec: "avc", frameRate: 30 }),
        audio: expect.objectContaining({
          codec: "opus",
          sampleRate: 48_000,
          numberOfChannels: 1,
        }),
      }),
    );
  });

  it("falls back before conversion when neither MP4 audio path is supported", async () => {
    state.audioSupported = false;
    state.opusSupported = false;
    expect(await exportWithWebCodecs(options({ format: "mp4" }))).toBeNull();
    expect(state.audioProbes).toEqual(["aac", "opus"]);
    expect(state.init).not.toHaveBeenCalled();
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("never silently drops a source audio track", async () => {
    state.discardAudio = true;
    expect(await exportWithWebCodecs(options())).toBeNull();
    expect(state.executing).toBe(false);
    expect(state.cancelled).toHaveBeenCalledOnce();
  });

  it("can export video-only sources without audio WebCodecs", async () => {
    state.includeAudio = false;
    vi.stubGlobal("AudioEncoder", undefined);
    expect(await exportWithWebCodecs(options({ format: "mp4" }))).toMatchObject(
      { extension: "mp4", requiresAudioConversion: false },
    );
    expect(state.audioProbes).toEqual([]);
    expect(state.init).toHaveBeenCalledWith(
      expect.objectContaining({
        output: expect.objectContaining({
          options: expect.objectContaining({
            format: expect.objectContaining({ options: { fastStart: false } }),
          }),
        }),
      }),
    );
  });

  it("surfaces rendering failures instead of silently retrying", async () => {
    const error = new Error("Unable to draw caption");
    await expect(
      exportWithWebCodecs(
        options({
          renderFrame: () => {
            throw error;
          },
        }),
      ),
    ).rejects.toBe(error);
    expect(state.cancelled).toHaveBeenCalledOnce();
  });

  it("cancels a pending encoder and never reports a successful download", async () => {
    state.execute = () => new Promise(() => {});
    const controller = new AbortController();
    const request = options({ signal: controller.signal });
    const result = exportWithWebCodecs(request);
    await vi.waitFor(() => expect(state.executing).toBe(true));
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(state.cancelled).toHaveBeenCalledOnce();
    expect(request.onProgress).not.toHaveBeenCalledWith(1);
  });

  it("cleans up a conversion that finishes initializing after cancellation", async () => {
    state.holdInit = true;
    const controller = new AbortController();
    const result = exportWithWebCodecs(options({ signal: controller.signal }));
    await vi.waitFor(() => expect(state.initialized).toBe(true));
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    state.resolveInit?.();
    await vi.waitFor(() => expect(state.cancelled).toHaveBeenCalledOnce());
    expect(state.executing).toBe(false);
  });

  it("stops on the file-size bound even if an encoder is still waiting", async () => {
    state.execute = () => new Promise(() => {});
    const result = exportWithWebCodecs(options());
    await vi.waitFor(() => expect(state.executing).toBe(true));
    state.write?.({ end: WEBCODECS_MAX_OUTPUT_BYTES + 1 });
    await expect(result).rejects.toThrow("100 MB");
    expect(state.cancelled).toHaveBeenCalledOnce();
  });

  it("releases a stalled operation after the watchdog expires", async () => {
    vi.useFakeTimers();
    state.execute = () => new Promise(() => {});
    const result = exportWithWebCodecs(options());
    const rejection = expect(result).rejects.toThrow("stopped responding");
    await vi.advanceTimersByTimeAsync(20_001);
    await rejection;
    expect(state.disposed).toHaveBeenCalledOnce();
  });
});
