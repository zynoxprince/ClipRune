import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  exportWithWebCodecs,
  WEBCODECS_MAX_OUTPUT_BYTES,
  type WebCodecsExportOptions,
} from "../src/lib/export-webcodecs";

import type { FileWrite } from "../src/lib/blob-file";
import type { LoadedMix } from "../src/lib/mix-audio";
import { NativeAudioUnsupportedError } from "../src/lib/native-audio-source";
import { untaggedColorSpace } from "../src/lib/source-color";
import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "../src/lib/native-audio-source";

type FakeSample = {
  displayWidth: number;
  displayHeight: number;
  timestamp: number;
  draw: () => void;
};
type FakeConfig = {
  video: { process: (sample: FakeSample) => unknown };
  output: {
    state: string;
    target: { writable: WritableStream<FileWrite>; options: unknown };
  };
};
const state = vi.hoisted(() => ({
  audioSupported: true,
  opusSupported: true,
  audioProbes: [] as string[],
  includeAudio: true,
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
  decoderConfig: { codec: "avc1.64001f" } as VideoDecoderConfig,
  codedHeight: 1080,
  usedDecoderConfig: null as null | VideoDecoderConfig,
  sourceAudioCodec: "opus",
  openNativeAudio: vi.fn(),
  openAudio: vi.fn(),
  nativeDisposed: vi.fn(),
  audioAdded: vi.fn<(sample: unknown) => Promise<void>>(),
  audioConfig: vi.fn(),
  audioClosed: vi.fn(),
  sampleClosed: vi.fn(),
  outputStarted: vi.fn(),
  outputFinalized: vi.fn(),
}));

vi.mock("../src/lib/native-audio-source", () => ({
  openNativeAudioSource: state.openNativeAudio,
  NativeAudioUnsupportedError: class extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

vi.mock("../src/lib/audio-reader", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/audio-reader")>()),
  openAudioReader: state.openAudio,
}));

async function writeOutput(
  { output }: FakeConfig,
  data: Uint8Array<ArrayBuffer>,
) {
  const writer = output.target.writable.getWriter();
  await writer.write({ data, position: 0 });
  writer.releaseLock();
}

vi.mock("mediabunny", () => {
  // Each opened file has its own track, as in the real library.
  const newVideoTrack = () => ({
    getDecoderConfig: async () => state.decoderConfig,
    getCodedHeight: async () => state.codedHeight,
    canDecode: async () => true,
    getDisplayWidth: async () => 320,
    getDisplayHeight: async () => 180,
    getFirstTimestamp: async () => state.firstVideoTimestamp,
    computeDuration: state.computeDuration,
  });
  let videoTrack = newVideoTrack();
  const audioTrack = {
    getCodec: async () => state.sourceAudioCodec,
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
        videoTrack = newVideoTrack();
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
    canEncodeAudio: async (wanted: string, config: object) => {
      // As in the real library, settings overrule the first argument.
      const { codec } = { codec: wanted, ...config };
      if (codec !== "aac" && codec !== "opus")
        throw new TypeError(`Unhandled codec '${codec}'.`);
      state.audioProbes.push(codec);
      return codec === "aac" ? state.audioSupported : state.opusSupported;
    },
    StreamTarget: class {
      constructor(
        public writable: WritableStream,
        public options: unknown,
      ) {}
      on(_event: string, callback: (range: { end: number }) => void) {
        state.write = callback;
      }
    },
    Mp4OutputFormat: class {
      constructor(public options: unknown) {}
    },
    WebMOutputFormat: class {},
    AudioSample: class {
      constructor(public options: unknown) {}
      close() {
        state.sampleClosed();
      }
    },
    AudioSampleSource: class {
      constructor(options: unknown) {
        state.audioConfig(options);
      }
      add(sample: unknown) {
        return state.audioAdded(sample);
      }
      close() {
        state.audioClosed();
      }
    },
    Output: class {
      state = "pending";
      constructor(public options: { target: unknown }) {}
      get target() {
        return this.options.target;
      }
      async cancel() {
        this.state = "canceled";
      }
      addAudioTrack() {}
      async start() {
        this.state = "started";
        state.outputStarted();
      }
      async finalize() {
        this.state = "finalized";
        state.outputFinalized();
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
          utilizedTracks: [videoTrack],
          onProgress: undefined as undefined | ((n: number) => void),
          async cancel() {
            this.state = "canceled";
            state.cancelled();
          },
          async execute() {
            if (this.state === "done") return;
            state.executing = true;
            this.state = "executing";
            state.usedDecoderConfig = await videoTrack.getDecoderConfig();
            if (state.execute) await state.execute();
            else {
              config.video.process({
                displayWidth: 320,
                displayHeight: 180,
                timestamp: 0.5,
                draw: vi.fn(),
              });
              this.onProgress?.(1);
              await writeOutput(config, new Uint8Array(20));
            }
            this.state = "done";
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
    sourceDuration: 60,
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
  state.execute = null;
  state.config = null;
  state.write = null;
  state.initialized = false;
  state.executing = false;
  state.holdInit = false;
  state.resolveInit = null;
  state.firstVideoTimestamp = 0;
  state.videoEndTimestamp = 60;
  state.sourceAudioCodec = "opus";
  state.decoderConfig = { codec: "avc1.64001f" };
  state.codedHeight = 1080;
  state.usedDecoderConfig = null;
  vi.clearAllMocks();
  const reader = () => ({
    // Readers of MP4 files tell the codec of the source as well.
    metadata: { codec: "aac-lc", sampleRate: 48_000, numberOfChannels: 1 },
    async decode(
      consume: (chunk: NativeAudioChunk) => Promise<void>,
      range: NativeAudioDecodeOptions,
    ) {
      const first = Math.round(range.startTime! * 48_000);
      const end = Math.round(range.endTime! * 48_000);
      for (let start = first; start < end; start += 1024) {
        const count = Math.min(1024, end - start);
        await consume({
          startFrame: start,
          sampleRate: 48_000,
          numberOfChannels: 1,
          numberOfFrames: count,
          planes: [new Float32Array(count)],
        });
      }
    },
  });
  state.openNativeAudio.mockImplementation(async () => ({
    ...reader(),
    dispose: state.nativeDisposed,
  }));
  state.openAudio.mockImplementation(async () => reader());
  state.audioAdded.mockResolvedValue(undefined);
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

describe("source color", () => {
  it("decodes untagged standard definition the way the player shows it", async () => {
    state.codedHeight = 360;
    state.decoderConfig = {
      codec: "avc1.64001f",
      colorSpace: { fullRange: false },
    };
    await exportWithWebCodecs(options());
    expect(state.usedDecoderConfig).toEqual({
      codec: "avc1.64001f",
      colorSpace: {
        primaries: "smpte170m",
        transfer: "smpte170m",
        matrix: "smpte170m",
        fullRange: false,
      },
    });
  });
  it("leaves HD video and named color standards alone", async () => {
    await exportWithWebCodecs(options());
    expect(state.usedDecoderConfig).toBe(state.decoderConfig);
    const bt709 = { matrix: "bt709" as const };
    for (const [codec, colorSpace, height] of [
      ["avc1.64001f", bt709, 360],
      ["avc1.64001f", undefined, 720],
      // This VP9 stream says BT.709 itself, so its codec string is shortened.
      ["vp09.00.21.08", { fullRange: false }, 360],
      ["vp09.00.21.08.01.01.01.01.01", { fullRange: true }, 360],
    ] as const)
      expect(untaggedColorSpace({ codec, colorSpace }, height)).toBeUndefined();
    for (const codec of [
      "vp8",
      "av01.0.01M.08",
      "vp09.00.21.08.01.02.02.02.00",
      "vp09.00.21.08.01.06.06.06.00",
    ])
      expect(untaggedColorSpace({ codec }, 480)?.matrix).toBe("smpte170m");
  });
});

describe("native export adapter contract", () => {
  it("drives corrected AAC alongside video and finalizes both tracks", async () => {
    state.sourceAudioCodec = "aac";
    const request = options();
    const result = await exportWithWebCodecs(request);
    expect(result?.extension).toBe("webm");
    expect(state.openNativeAudio).toHaveBeenCalledWith(request.sourceBlob, {
      duration: 60,
      signal: expect.any(AbortSignal),
      maxSourceBytes: 500 * 1024 * 1024,
      maxDurationSeconds: 86400,
    });
    expect(state.init).toHaveBeenCalledWith(
      expect.objectContaining({
        composable: true,
        audio: { discard: true },
        video: expect.objectContaining({ frameRate: 30 }),
      }),
    );
    expect(state.init.mock.calls[0][0]).not.toHaveProperty("tags");
    expect(state.openAudio).not.toHaveBeenCalled();
    expect(state.audioConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        codec: "opus",
      }),
    );
    expect(state.outputStarted).toHaveBeenCalledOnce();
    expect(state.outputFinalized).toHaveBeenCalledOnce();
    expect(state.audioClosed).toHaveBeenCalledOnce();
    expect(state.sampleClosed).toHaveBeenCalledTimes(
      state.audioAdded.mock.calls.length,
    );
    expect(state.audioAdded.mock.calls[0][0]).toMatchObject({
      options: { timestamp: 0, sampleRate: 48_000, numberOfChannels: 1 },
    });
    expect(state.nativeDisposed).toHaveBeenCalledOnce();
    const progress = vi
      .mocked(request.onProgress)
      .mock.calls.map(([value]) => value);
    expect(progress.at(-1)).toBe(1);
    expect(
      progress.every(
        (value, index) =>
          value >= 0 && value <= 1 && (!index || value >= progress[index - 1]),
      ),
    ).toBe(true);
  });

  it("reads an unsupported AAC configuration like any other sound", async () => {
    state.sourceAudioCodec = "aac";
    state.openNativeAudio.mockRejectedValueOnce(
      new NativeAudioUnsupportedError("sample-rate", "Not enabled"),
    );
    expect(await exportWithWebCodecs(options())).not.toBeNull();
    expect(state.openAudio).toHaveBeenCalledOnce();
    expect(state.audioConfig).toHaveBeenCalledWith(
      expect.objectContaining({ codec: "opus" }),
    );
    expect(state.audioAdded).toHaveBeenCalled();
    expect(state.audioClosed).toHaveBeenCalledOnce();
  });

  /** What reached the encoder: its formats, and how much of it. */
  const encoded = () => {
    const samples = state.audioAdded.mock.calls.map(
      ([sample]) =>
        (
          sample as {
            options: {
              data: Float32Array;
              sampleRate: number;
              numberOfChannels: number;
            };
          }
        ).options,
    );
    return {
      formats: new Set(
        samples.map(
          ({ sampleRate, numberOfChannels }) =>
            `${sampleRate} Hz, ${numberOfChannels}`,
        ),
      ),
      frames: samples.reduce(
        (sum, { data, numberOfChannels }) =>
          sum + data.length / numberOfChannels,
        0,
      ),
    };
  };

  it("encodes 48 kHz stereo at most, whatever was recorded", async () => {
    state.openAudio.mockResolvedValueOnce({
      metadata: { sampleRate: 44_100, numberOfChannels: 6 },
      async decode(
        consume: (chunk: NativeAudioChunk) => Promise<void>,
        range: NativeAudioDecodeOptions,
      ) {
        const startFrame = Math.round(range.startTime! * 44_100);
        const end = Math.round(range.endTime! * 44_100);
        for (let at = startFrame; at < end; at += 4096) {
          const numberOfFrames = Math.min(4096, end - at);
          await consume({
            startFrame: at,
            sampleRate: 44_100,
            numberOfChannels: 6,
            numberOfFrames,
            planes: Array.from(
              { length: 6 },
              () => new Float32Array(numberOfFrames),
            ),
          });
        }
      },
    });
    expect(await exportWithWebCodecs(options())).not.toBeNull();
    expect(encoded()).toEqual({
      formats: new Set(["48000 Hz, 2"]),
      frames: Math.round((12.1 - 10.2) * 48_000),
    });
  });

  it("gives a video without sound its music", async () => {
    state.includeAudio = false;
    const sound: LoadedMix = {
      mix: {
        duration: 12.1 - 10.2,
        voice: new Float32Array([1]),
        mono: false,
        limited: true,
        music: {
          choice: { id: "song", name: "Song" },
          start: 0,
          gains: new Float32Array([1]),
        },
      },
      music: {
        planes: [new Float32Array(100), new Float32Array(100)],
        from: 0,
        to: 100,
        gain: 1,
      },
    };
    expect(await exportWithWebCodecs(options({ sound }))).not.toBeNull();
    expect(state.openAudio).not.toHaveBeenCalled();
    expect(encoded()).toEqual({
      formats: new Set(["48000 Hz, 2"]),
      frames: Math.round((12.1 - 10.2) * 48_000),
    });
    // Without an encoder for it, recording has to add the music.
    vi.stubGlobal("AudioEncoder", undefined);
    expect(await exportWithWebCodecs(options({ sound }))).toBeNull();
    expect(await exportWithWebCodecs(options())).not.toBeNull();
  });

  it("rejects unsafe AAC presentation before conversion without recording fallback", async () => {
    state.sourceAudioCodec = "aac";
    const error = new Error("Multiple MP4 presentation edits are unsupported");
    state.openNativeAudio.mockRejectedValueOnce(error);
    await expect(exportWithWebCodecs(options())).rejects.toBe(error);
    expect(state.init).not.toHaveBeenCalled();
  });

  it("does not finalize when the corrected audio encoder fails", async () => {
    state.sourceAudioCodec = "aac";
    const error = new Error("Audio encode failed");
    state.audioAdded.mockRejectedValueOnce(error);
    await expect(exportWithWebCodecs(options())).rejects.toBe(error);
    expect(state.outputFinalized).not.toHaveBeenCalled();
    expect(state.nativeDisposed).toHaveBeenCalledOnce();
    expect(state.sampleClosed).toHaveBeenCalledOnce();
  });

  it("aborts pending AAC preflight and releases a source returned after cancellation", async () => {
    state.sourceAudioCodec = "aac";
    let finish: (source: unknown) => void = () => {};
    state.openNativeAudio.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const controller = new AbortController();
    const result = exportWithWebCodecs(options({ signal: controller.signal }));
    await vi.waitFor(() =>
      expect(state.openNativeAudio).toHaveBeenCalledOnce(),
    );
    const internalSignal = state.openNativeAudio.mock.calls[0][1]
      .signal as AbortSignal;
    expect(internalSignal.aborted).toBe(false);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(internalSignal.aborted).toBe(true);
    finish({ dispose: state.nativeDisposed });
    await vi.waitFor(() => expect(state.nativeDisposed).toHaveBeenCalledOnce());
    expect(state.init).not.toHaveBeenCalled();
  });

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
    expect(request.onProgress).toHaveBeenCalledWith(0.98);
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
      }),
    );
    expect(state.audioConfig).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ codec: "aac" }),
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
      }),
    );
    expect(state.audioConfig).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        codec: "opus",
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

  it("never silently drops a sound it cannot read", async () => {
    const error = new Error("Decoding failed");
    state.openAudio.mockRejectedValueOnce(error);
    await expect(exportWithWebCodecs(options())).rejects.toBe(error);
    expect(state.init).not.toHaveBeenCalled();
  });

  it("adds no audio track where the source's holds no sound", async () => {
    state.openAudio.mockResolvedValueOnce(undefined);
    expect(await exportWithWebCodecs(options())).toMatchObject({
      extension: "webm",
    });
    expect(state.audioConfig).not.toHaveBeenCalled();
    expect(state.outputFinalized).toHaveBeenCalledOnce();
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

  it.each(["opus", "aac"])(
    "stops %s on the file-size bound even if an encoder is still waiting",
    async (codec) => {
      state.sourceAudioCodec = codec;
      state.execute = () => new Promise(() => {});
      const result = exportWithWebCodecs(options());
      await vi.waitFor(() => expect(state.executing).toBe(true));
      state.write?.({ end: WEBCODECS_MAX_OUTPUT_BYTES + 1 });
      await expect(result).rejects.toThrow("larger than the 2.0 GB");
      expect(state.cancelled).toHaveBeenCalledOnce();
    },
  );

  it("stops at the smaller remaining batch limit during encoding", async () => {
    state.execute = () => new Promise(() => {});
    const result = exportWithWebCodecs(options({ maxOutputBytes: 17 }));
    await vi.waitFor(() => expect(state.executing).toBe(true));
    state.write?.({ end: 18 });
    await expect(result).rejects.toMatchObject({
      name: "ExportSizeLimitError",
      limitBytes: 17,
    });
    expect(state.cancelled).toHaveBeenCalledOnce();
  });

  it("also checks final native output when no incremental write callback fires", async () => {
    await expect(
      exportWithWebCodecs(options({ maxOutputBytes: 19 })),
    ).rejects.toMatchObject({ name: "ExportSizeLimitError", limitBytes: 19 });
    expect(
      (await exportWithWebCodecs(options({ maxOutputBytes: 20 })))?.blob.size,
    ).toBe(20);
  });

  it("cannot raise the native ceiling through a larger requested limit", async () => {
    state.execute = () => new Promise(() => {});
    const result = exportWithWebCodecs(
      options({ maxOutputBytes: WEBCODECS_MAX_OUTPUT_BYTES * 2 }),
    );
    await vi.waitFor(() => expect(state.executing).toBe(true));
    state.write?.({ end: WEBCODECS_MAX_OUTPUT_BYTES + 1 });
    await expect(result).rejects.toMatchObject({
      limitBytes: WEBCODECS_MAX_OUTPUT_BYTES,
    });
  });

  it("rejects invalid limits before probing or allocating encoder resources", async () => {
    await expect(
      exportWithWebCodecs(options({ maxOutputBytes: 0 })),
    ).rejects.toThrow("positive whole byte");
    expect(state.encodeVideo).not.toHaveBeenCalled();
    expect(state.initialized).toBe(false);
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
