import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  exportWithWebCodecs,
  WEBCODECS_MAX_OUTPUT_BYTES,
  type WebCodecsExportOptions,
} from "../src/lib/export-webcodecs";

import type { FileWrite } from "../src/lib/blob-file";
import type { Cutout } from "../src/lib/cutout-protocol";
import type { LoadedMix } from "../src/lib/mix-audio";
import { NativeAudioUnsupportedError } from "../src/lib/native-audio-source";
import { untaggedColorSpace } from "../src/lib/source-color";
import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "../src/lib/native-audio-source";

type FakeOutput = {
  state: string;
  target: { writable?: WritableStream<FileWrite>; options?: unknown };
  options: { format: { options?: unknown } };
};
const state = vi.hoisted(() => ({
  audioSupported: true,
  opusSupported: true,
  audioProbes: [] as string[],
  includeAudio: true,
  disposed: vi.fn(),
  cancelled: vi.fn(),
  encodeVideo: vi.fn(async () => true),
  /** What encoding one picture takes, if it does not work right away. */
  encode: null as null | (() => Promise<void>),
  write: null as null | ((range: { end: number }) => void),
  videoConfig: vi.fn(),
  /** The moments of the source that are read. */
  times: [] as number[],
  pictureAdded: vi.fn<(timestamp: number, duration: number) => void>(),
  pictureClosed: vi.fn(),
  picturesReleased: vi.fn(),
  getFirstTimestamp: vi.fn(async () => 0),
  decoderConfig: { codec: "avc1.64001f" } as VideoDecoderConfig,
  codedHeight: 1080,
  usedDecoderConfig: null as null | VideoDecoderConfig,
  sourceAudioCodec: "opus",
  openNativeAudio: vi.fn(),
  openAudio: vi.fn(),
  nativeDisposed: vi.fn(),
  openAac: vi.fn(),
  aacAdvanced: vi.fn<(until: number) => Promise<void>>(),
  aacFinished: vi.fn(async () => {}),
  aacDisposed: vi.fn(),
  audioAdded: vi.fn<(sample: unknown) => Promise<void>>(),
  audioConfig: vi.fn(),
  audioClosed: vi.fn(),
  sampleClosed: vi.fn(),
  outputStarted: vi.fn(),
  outputFinalized: vi.fn(),
  outputs: [] as FakeOutput[],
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

vi.mock("../src/lib/aac-sound", () => ({ openAacSound: state.openAac }));

vi.mock("mediabunny", () => {
  const videoTrack = () => ({
    getDecoderConfig: async () => state.decoderConfig,
    getCodedHeight: async () => state.codedHeight,
    canDecode: async () => true,
    getDisplayWidth: async () => 320,
    getDisplayHeight: async () => 180,
    getFirstTimestamp: state.getFirstTimestamp,
  });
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
        return videoTrack();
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
    BufferTarget: class {
      buffer = new ArrayBuffer(7);
    },
    VideoSampleSink: class {
      constructor(private track: ReturnType<typeof videoTrack>) {}
      async *samplesAtTimestamps(times: number[]) {
        state.times = times;
        state.usedDecoderConfig = await this.track.getDecoderConfig();
        try {
          for (const time of times)
            yield {
              displayWidth: 320,
              displayHeight: 180,
              // Pictures begin every 40 ms, and are shown until the next one.
              timestamp: Math.floor(time / 0.04) * 0.04,
              draw: vi.fn(),
              close: state.pictureClosed,
            };
        } finally {
          state.picturesReleased();
        }
      }
    },
    CanvasSource: class {
      constructor(_canvas: unknown, config: unknown) {
        state.videoConfig(config);
      }
      async add(timestamp: number, duration: number) {
        state.pictureAdded(timestamp, duration);
        await state.encode?.();
      }
      close() {}
    },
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
      target: FakeOutput["target"];
      constructor(public options: FakeOutput & FakeOutput["options"]) {
        this.target = options.target;
        state.outputs.push(this);
      }
      async cancel() {
        if (this.state === "canceled") return;
        this.state = "canceled";
        state.cancelled();
      }
      addVideoTrack() {}
      addAudioTrack() {}
      async start() {
        this.state = "started";
        state.outputStarted();
      }
      async finalize() {
        this.state = "finalized";
        state.outputFinalized();
        const writer = this.target.writable?.getWriter();
        await writer?.write({ data: new Uint8Array(20), position: 0 });
        writer?.releaseLock();
      }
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
  state.encode = null;
  state.write = null;
  state.times = [];
  state.outputs = [];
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
  state.getFirstTimestamp.mockResolvedValue(0);
  state.aacAdvanced.mockResolvedValue(undefined);
  state.openAac.mockImplementation(
    async (_bunny, _sound, onProgress: (share: number) => void) => {
      onProgress(1);
      return {
        addTo: () => ({
          advanceUntil: state.aacAdvanced,
          finish: state.aacFinished,
        }),
        dispose: state.aacDisposed,
      };
    },
  );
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
    expect(state.pictureAdded).toHaveBeenCalledTimes(Math.ceil(1.9 * 30));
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

  it("rejects unsafe AAC presentation before encoding without recording fallback", async () => {
    state.sourceAudioCodec = "aac";
    const error = new Error("Multiple MP4 presentation edits are unsupported");
    state.openNativeAudio.mockRejectedValueOnce(error);
    await expect(exportWithWebCodecs(options())).rejects.toBe(error);
    expect(state.outputStarted).not.toHaveBeenCalled();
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
    expect(state.outputStarted).not.toHaveBeenCalled();
  });

  it("holds the first picture for a clip that starts before it", async () => {
    state.getFirstTimestamp.mockResolvedValue(11);
    expect(await exportWithWebCodecs(options())).not.toBeNull();
    // 10.2 to 11 s shows the picture that begins at 11 s, like a player does.
    expect(state.times.filter((time) => time === 11)).toHaveLength(24);
    expect(state.times.at(-1)).toBeCloseTo(12.1 - 1 / 30, 2);
    expect(state.pictureAdded).toHaveBeenCalledTimes(57);
  });

  it("falls back before encoding for a track without any picture", async () => {
    state.getFirstTimestamp.mockResolvedValue(Infinity);
    expect(await exportWithWebCodecs(options())).toBeNull();
    expect(state.outputStarted).not.toHaveBeenCalled();
    expect(state.audioProbes).toEqual([]);
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("aborts a pending lookup before encoding can begin", async () => {
    let finishLookup: (time: number) => void = () => {};
    state.getFirstTimestamp.mockImplementationOnce(
      () =>
        new Promise<number>((resolve) => {
          finishLookup = resolve;
        }),
    );
    const controller = new AbortController();
    const result = exportWithWebCodecs(options({ signal: controller.signal }));
    await vi.waitFor(() =>
      expect(state.getFirstTimestamp).toHaveBeenCalledOnce(),
    );
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    finishLookup(0);
    await Promise.resolve();
    expect(state.outputStarted).not.toHaveBeenCalled();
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
    expect(state.audioProbes).toEqual(["opus"]);
    const frames = vi.mocked(request.renderFrame).mock.calls;
    expect(frames).toHaveLength(57);
    frames.forEach(([, , time, width, height, pictureTime], index) => {
      expect(time).toBeCloseTo(10.2 + index / 30, 9);
      expect([width, height]).toEqual([720, 1280]);
      // A crop belongs to its picture, which can have begun a bit earlier.
      expect(pictureTime).toBeLessThanOrEqual(time + 0.0005);
      expect(pictureTime).toBeGreaterThan(time - 0.04);
    });
    // A clip does not have to end with a whole frame.
    const added = state.pictureAdded.mock.calls;
    expect(added[0]).toEqual([0, 1 / 30]);
    expect(added[56][0] + added[56][1]).toBeCloseTo(1.9, 9);
    expect(state.pictureClosed).toHaveBeenCalledTimes(57);
    expect(state.picturesReleased).toHaveBeenCalledOnce();
    expect(request.onProgress).toHaveBeenCalledWith(0.98);
    expect(request.onProgress).toHaveBeenLastCalledWith(1);
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  describe("with people who have to be found", () => {
    /** Knows somebody else in every picture. */
    const find: WebCodecsExportOptions["findPeople"] = async (pictures) => ({
      async next() {
        const picture = await pictures.next();
        if (!picture) return;
        const cutout = { area: { x: picture.began } } as Cutout;
        return { ...picture, cutout };
      },
      close: pictures.close,
    });

    it("draws every picture together with those who are in it", async () => {
      const findPeople = vi.fn(find);
      const request = options({ findPeople });
      await exportWithWebCodecs(request);
      expect(findPeople).toHaveBeenCalledOnce();
      expect(findPeople.mock.lastCall![1]).toHaveLength(57);
      const frames = vi.mocked(request.renderFrame).mock.calls;
      expect(frames).toHaveLength(57);
      for (const [, , , , , pictureTime, cutout] of frames)
        expect(cutout).toEqual({ area: { x: pictureTime } });
      // Whoever still works for it hears that it is over.
      expect(findPeople.mock.lastCall![2].aborted).toBe(true);
      expect(state.picturesReleased).toHaveBeenCalledOnce();
    });

    it("lets them take their time to get ready", async () => {
      vi.useFakeTimers();
      const { promise, resolve } = Promise.withResolvers<void>();
      const onStage = vi.fn();
      const result = exportWithWebCodecs(
        options({
          onStage,
          findPeople: async (...given) => {
            await promise;
            return find(...given);
          },
        }),
      );
      await vi.advanceTimersByTimeAsync(50_000);
      expect(onStage).not.toHaveBeenCalledWith(
        "Encoding your clip on your device",
      );
      resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect((await result)?.extension).toBe("webm");
      expect(onStage).toHaveBeenCalledWith("Encoding your clip on your device");
    });

    it("never goes on without them", async () => {
      const failing = async () => {
        throw new Error("Nobody can be found.");
      };
      await expect(
        exportWithWebCodecs(options({ findPeople: failing })),
      ).rejects.toThrow("Nobody can be found.");
      expect(state.pictureAdded).not.toHaveBeenCalled();
      const controller = new AbortController();
      const waiting = exportWithWebCodecs(
        options({
          signal: controller.signal,
          findPeople: () => {
            controller.abort();
            return new Promise(() => {});
          },
        }),
      );
      await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
      expect(state.outputFinalized).not.toHaveBeenCalled();
    });

    it("does not go on if they are found after it was stopped", async () => {
      const controller = new AbortController();
      const { promise, resolve } = Promise.withResolvers<void>();
      const onStage = vi.fn();
      const stopped = exportWithWebCodecs(
        options({
          ...{ onStage, signal: controller.signal },
          findPeople: async (...given) => {
            controller.abort();
            await promise;
            return find(...given);
          },
        }),
      );
      await expect(stopped).rejects.toMatchObject({ name: "AbortError" });
      resolve();
      await new Promise((done) => setTimeout(done, 5));
      expect(onStage).not.toHaveBeenCalledWith(
        "Encoding your clip on your device",
      );
    });

    it("needs nobody in a recording without a picture", async () => {
      const findPeople = vi.fn(find);
      await exportWithWebCodecs(options({ audioOnly: true, findPeople }));
      expect(findPeople).not.toHaveBeenCalled();
    });
  });

  it("goes from one part to the next where something is cut out", async () => {
    const request = options({
      parts: [
        [10.2, 10.7],
        [11.5, 12.1],
      ],
    });
    await exportWithWebCodecs(request);
    const times = vi
      .mocked(request.renderFrame)
      .mock.calls.map(([, , time]) => time);
    expect(times).toHaveLength(33);
    expect(times[14]).toBeCloseTo(10.2 + 14 / 30, 9);
    expect(times[15]).toBeCloseTo(11.5, 9);
    expect(state.pictureAdded.mock.lastCall![0]).toBeCloseTo(32 / 30, 9);
  });

  it.each([
    { speed: 1.5, pictures: 38 },
    { speed: 0.5, pictures: 114 },
  ])(
    "plays a clip at $speed times its speed, still with 30 pictures a second",
    async ({ speed, pictures }) => {
      const request = options({ speed });
      await exportWithWebCodecs(request);
      const times = vi
        .mocked(request.renderFrame)
        .mock.calls.map(([, , time]) => time);
      expect(times).toHaveLength(pictures);
      for (const [index, time] of times.entries())
        expect(time).toBeCloseTo(10.2 + (index / 30) * speed, 9);
      const [timestamp, duration] = state.pictureAdded.mock.lastCall!;
      expect(timestamp).toBeCloseTo((pictures - 1) / 30, 9);
      expect(timestamp + duration).toBeCloseTo(1.9 / speed, 9);
      expect(encoded().frames).toBe(Math.round((1.9 * 48_000) / speed));
    },
  );

  it("prefers direct AAC and does not probe the hybrid codec when AAC is supported", async () => {
    const result = await exportWithWebCodecs(options({ format: "mp4" }));
    expect(result).toMatchObject({ extension: "mp4" });
    expect(state.audioProbes).toEqual(["aac"]);
    expect(state.videoConfig).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ codec: "avc" }),
    );
    expect(state.audioConfig).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ codec: "aac" }),
    );
    expect(state.openAac).not.toHaveBeenCalled();
  });

  describe("without an encoder for AAC", () => {
    beforeEach(() => {
      state.audioSupported = false;
    });

    it("converts the sound first, and writes the video only once", async () => {
      state.openAac.mockImplementationOnce(
        async (_bunny, sound, onProgress) => {
          expect(sound).toEqual(new Blob([new ArrayBuffer(7)]));
          expect(state.pictureAdded).not.toHaveBeenCalled();
          onProgress(1);
          return {
            addTo: (output: FakeOutput) => {
              expect(output).toBe(state.outputs[0]);
              return {
                advanceUntil: state.aacAdvanced,
                finish: state.aacFinished,
              };
            },
            dispose: state.aacDisposed,
          };
        },
      );
      const request = options({ format: "mp4" });
      const result = await exportWithWebCodecs(request);
      expect(result?.blob.type).toBe("video/mp4");
      expect(state.audioProbes).toEqual(["aac", "opus"]);
      expect(state.audioConfig).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ codec: "opus" }),
      );
      expect(state.outputs).toHaveLength(2);
      const [video, sound] = state.outputs;
      expect(video.options.format).toMatchObject({
        options: { fastStart: false },
      });
      expect(sound.target.writable).toBeUndefined();
      expect([video.state, sound.state]).toEqual(["finalized", "finalized"]);
      // Side by side with the picture, and then all that is left.
      expect(state.aacAdvanced.mock.calls.map(([until]) => until)).toEqual([
        0.5, 1, 1.5, 1.9000000000000004,
      ]);
      expect(state.aacFinished).toHaveBeenCalledOnce();
      expect(state.aacDisposed).toHaveBeenCalledOnce();
      const progress = vi
        .mocked(request.onProgress)
        .mock.calls.map(([value]) => value);
      expect(progress).toEqual([...progress].sort((a, b) => a - b));
      // Something moves while the sound is converted, but not too much.
      const soundDone = progress.filter((value) => value <= 0.098);
      expect(soundDone.length).toBeGreaterThan(1);
      expect(progress.at(-1)).toBe(1);
    });

    it("lets the converter take its time to load", async () => {
      vi.useFakeTimers();
      const convert = state.openAac.getMockImplementation()!;
      state.openAac.mockImplementationOnce(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 55_000));
        return convert(...args);
      });
      const result = exportWithWebCodecs(options({ format: "mp4" }));
      await vi.advanceTimersByTimeAsync(56_000);
      expect((await result)?.extension).toBe("mp4");
    });

    it("disposes of a sound that arrives after cancellation", async () => {
      const convert = state.openAac.getMockImplementation()!;
      let arrive = () => {};
      state.openAac.mockImplementationOnce(async (bunny, sound) => {
        await new Promise<void>((resolve) => (arrive = resolve));
        return convert(bunny, sound, () => {});
      });
      const controller = new AbortController();
      const result = exportWithWebCodecs(
        options({ format: "mp4", signal: controller.signal }),
      );
      await vi.waitFor(() => expect(state.openAac).toHaveBeenCalledOnce());
      expect(state.openAac.mock.calls[0][3]).toBe(controller.signal);
      controller.abort();
      await expect(result).rejects.toMatchObject({ name: "AbortError" });
      arrive();
      await vi.waitFor(() => expect(state.aacDisposed).toHaveBeenCalledOnce());
      expect(state.pictureAdded).not.toHaveBeenCalled();
    });

    it("fails before hours of encoding when the sound cannot be converted", async () => {
      const error = new Error("The MP4 converter could not load.");
      state.openAac.mockRejectedValueOnce(error);
      await expect(
        exportWithWebCodecs(options({ format: "mp4" })),
      ).rejects.toBe(error);
      expect(state.pictureAdded).not.toHaveBeenCalled();
    });
  });

  it("falls back before encoding when neither MP4 audio path is supported", async () => {
    state.audioSupported = false;
    state.opusSupported = false;
    expect(await exportWithWebCodecs(options({ format: "mp4" }))).toBeNull();
    expect(state.audioProbes).toEqual(["aac", "opus"]);
    expect(state.outputStarted).not.toHaveBeenCalled();
    expect(state.disposed).toHaveBeenCalledOnce();
  });

  it("never silently drops a sound it cannot read", async () => {
    const error = new Error("Decoding failed");
    state.openAudio.mockRejectedValueOnce(error);
    await expect(exportWithWebCodecs(options())).rejects.toBe(error);
    expect(state.outputStarted).not.toHaveBeenCalled();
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
      { extension: "mp4" },
    );
    expect(state.audioProbes).toEqual([]);
    expect(state.outputs).toHaveLength(1);
  });

  it("needs no picture for a recording without video", async () => {
    // Browsers without a video decoder can export these as well.
    vi.stubGlobal("VideoDecoder", undefined);
    const prepared: number[] = [];
    const request = options({
      audioOnly: true,
      prepareFrame: async (time) => void prepared.push(time),
    });
    const result = await exportWithWebCodecs(request);
    expect(result).toMatchObject({ extension: "webm", width: 720 });
    const frames = vi.mocked(request.renderFrame).mock.calls;
    expect(frames).toHaveLength(57);
    frames.forEach(([, source, time, , , pictureTime], index) => {
      expect(source).toBeNull();
      expect(time).toBeCloseTo(10.2 + index / 30, 9);
      expect(time).toBe(prepared[index]);
      expect(pictureTime).toBeUndefined();
    });
    expect(state.pictureAdded).toHaveBeenCalledTimes(57);
    expect(state.audioAdded).toHaveBeenCalled();
    expect(state.pictureClosed).not.toHaveBeenCalled();
    expect(state.outputFinalized).toHaveBeenCalledOnce();
    // Anything else has to have one that can be read.
    expect(await exportWithWebCodecs(options())).toBeNull();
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

  /** An encoder that never gets done with its first picture. */
  const startStuck = (request: WebCodecsExportOptions) => {
    state.encode = () => new Promise(() => {});
    return {
      result: exportWithWebCodecs(request),
      encoding: vi.waitFor(() =>
        expect(state.pictureAdded).toHaveBeenCalledOnce(),
      ),
    };
  };

  it("cancels a pending encoder and never reports a successful download", async () => {
    const controller = new AbortController();
    const request = options({ signal: controller.signal });
    const { result, encoding } = startStuck(request);
    await encoding;
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(state.cancelled).toHaveBeenCalledOnce();
    expect(request.onProgress).not.toHaveBeenCalledWith(1);
  });

  it.each(["opus", "aac"])(
    "stops %s on the file-size bound even if an encoder is still waiting",
    async (codec) => {
      state.sourceAudioCodec = codec;
      const { result, encoding } = startStuck(options());
      await encoding;
      state.write?.({ end: WEBCODECS_MAX_OUTPUT_BYTES + 1 });
      await expect(result).rejects.toThrow("larger than the 2.0 GB");
      expect(state.cancelled).toHaveBeenCalledOnce();
    },
  );

  it("stops at the smaller remaining batch limit during encoding", async () => {
    const { result, encoding } = startStuck(options({ maxOutputBytes: 17 }));
    await encoding;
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
    const { result, encoding } = startStuck(
      options({ maxOutputBytes: WEBCODECS_MAX_OUTPUT_BYTES * 2 }),
    );
    await encoding;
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
    expect(state.outputs).toEqual([]);
  });

  it("releases a stalled operation after the watchdog expires", async () => {
    vi.useFakeTimers();
    const { result } = startStuck(options());
    const rejection = expect(result).rejects.toThrow("stopped responding");
    await vi.advanceTimersByTimeAsync(20_001);
    await rejection;
    expect(state.disposed).toHaveBeenCalledOnce();
  });
});
