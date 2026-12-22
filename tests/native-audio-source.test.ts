import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  NativeAudioUnsupportedError,
  openNativeAudioSource,
  type NativeAudioChunk,
  type NativeAudioSourceOptions,
} from "../src/lib/native-audio-source";
import {
  Mp4PresentationError,
  type Mp4AudioPresentation,
} from "../src/lib/mp4-presentation";

const mock = vi.hoisted(() => ({
  input: vi.fn(),
  blob: vi.fn(),
  dispose: vi.fn(),
  canRead: vi.fn(),
  tracks: vi.fn(),
  primary: vi.fn(),
  audioSink: vi.fn(),
  samples: vi.fn(),
  packetSink: vi.fn(),
  firstPacket: vi.fn(),
  keyPacket: vi.fn(),
  nextPacket: vi.fn(),
  presentation: vi.fn(),
}));

vi.mock("mediabunny", () => ({
  MP4: { name: "MP4-only" },
  Input: class {
    constructor(options: unknown) {
      mock.input(options);
    }
    canRead = mock.canRead;
    getTracks = mock.tracks;
    getPrimaryAudioTrack = mock.primary;
    dispose = mock.dispose;
  },
  BlobSource: class {
    constructor(source: Blob, options: unknown) {
      mock.blob(source, options);
    }
  },
  AudioSampleSink: class {
    constructor(track: unknown) {
      mock.audioSink(track);
    }
    samples = mock.samples;
  },
  EncodedPacketSink: class {
    constructor(track: unknown) {
      mock.packetSink(track);
    }
    getFirstPacket = mock.firstPacket;
    getKeyPacket = mock.keyPacket;
    getNextPacket = mock.nextPacket;
  },
}));
vi.mock("../src/lib/mp4-presentation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/mp4-presentation")>()),
  readMp4AudioPresentation: mock.presentation,
}));

const RATE = 8000;
const PACKET_FRAMES = 1024;
const sourceBlob = new Blob([new Uint8Array(16)]);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function aacConfig(channels: number, rate = RATE) {
  const rateIndex = rate === 48000 ? 3 : rate === 16000 ? 8 : 11;
  const bits = (2 << 11) | (rateIndex << 7) | (channels << 3);
  return {
    codec: "mp4a.40.2",
    sampleRate: rate,
    numberOfChannels: channels,
    description: new Uint8Array([bits >> 8, bits & 255]),
  };
}

function audioSample(
  index: number,
  timestamp: number,
  channels: number,
  frames = PACKET_FRAMES,
) {
  const planes = Array.from({ length: channels }, (_, channel) =>
    Float32Array.from(
      { length: frames },
      (_, frame) => 1 + index * 10000 + channel * 100000 + frame,
    ),
  );
  return {
    sampleRate: RATE,
    numberOfChannels: channels,
    numberOfFrames: frames,
    timestamp,
    copyTo: vi.fn(
      (
        destination: Float32Array,
        options: {
          planeIndex: number;
          format: string;
          frameOffset: number;
          frameCount: number;
        },
      ) => {
        expect(options.format).toBe("f32-planar");
        expect(destination.length).toBe(options.frameCount);
        expect(options.frameCount).toBeLessThanOrEqual(4096);
        destination.set(
          planes[options.planeIndex].subarray(
            options.frameOffset,
            options.frameOffset + options.frameCount,
          ),
        );
      },
    ),
    // Invalidate the decoder's storage on close, so retained callback data must
    // actually be owned copies rather than aliases of native sample memory.
    close: vi.fn(() => planes.forEach((plane) => plane.fill(Number.NaN))),
  };
}

function fixture({
  starts = [0, PACKET_FRAMES],
  channels = 1,
  durationFrames = 2 * PACKET_FRAMES,
  lastFrames = PACKET_FRAMES,
  presentation: overrides = {},
}: {
  starts?: number[];
  channels?: number;
  durationFrames?: number;
  lastFrames?: number;
  presentation?: Partial<Mp4AudioPresentation>;
} = {}) {
  const duration = durationFrames / RATE;
  const packets = starts.map((start, index) => ({
    index,
    data: new Uint8Array([1]),
    timestamp: start / RATE,
    duration: PACKET_FRAMES / RATE,
  }));
  // Deliberately flatten decoded timestamps after the first packet: encoded
  // timestamps, rather than decoder output timestamps, must preserve gaps.
  const samples = starts.map((_, index) =>
    audioSample(
      index,
      ((starts[0] ?? 0) + index * PACKET_FRAMES) / RATE,
      channels,
      index === starts.length - 1 ? lastFrames : PACKET_FRAMES,
    ),
  );
  const track = {
    id: 7,
    getCodec: vi.fn().mockResolvedValue("aac"),
    getSampleRate: vi.fn().mockResolvedValue(RATE),
    getNumberOfChannels: vi.fn().mockResolvedValue(channels),
    getDecoderConfig: vi.fn().mockResolvedValue(aacConfig(channels)),
    getTimeResolution: vi.fn().mockResolvedValue(RATE),
    getFirstTimestamp: vi.fn().mockResolvedValue((starts[0] ?? 0) / RATE),
    canDecode: vi.fn().mockResolvedValue(true),
  };
  const presentation: Mp4AudioPresentation = {
    trackId: track.id,
    movieTimescale: RATE,
    mediaTimescale: RATE,
    movieDuration: duration,
    mediaDuration: duration,
    trackDuration: duration,
    presentationStart: 0,
    presentationEnd: duration,
    mediaTimeOffset: 0,
    hasEdit: false,
    ...overrides,
  };
  let nextIndex = 0;
  const iterator = {
    next: vi.fn(async () =>
      nextIndex < samples.length
        ? { value: samples[nextIndex++], done: false as const }
        : { value: undefined, done: true as const },
    ),
    return: vi.fn(async () => ({ value: undefined, done: true as const })),
    [Symbol.asyncIterator]() {
      return this;
    },
  };
  mock.canRead.mockResolvedValue(true);
  mock.tracks.mockResolvedValue([track]);
  mock.primary.mockResolvedValue(track);
  mock.presentation.mockResolvedValue(presentation);
  mock.firstPacket.mockResolvedValue(packets[0] ?? null);
  mock.nextPacket.mockImplementation(
    async (packet: { index: number }) => packets[packet.index + 1] ?? null,
  );
  mock.samples.mockReturnValue(iterator);
  return { track, packets, samples, iterator, presentation, duration };
}

function collect(chunks: NativeAudioChunk[], channel = 0) {
  return chunks.flatMap((chunk) => Array.from(chunk.planes[channel]));
}

function expectDense(
  chunks: NativeAudioChunk[],
  start: number,
  end: number,
  channels = 1,
) {
  let frame = start;
  for (const chunk of chunks) {
    expect(chunk.startFrame).toBe(frame);
    expect(chunk.sampleRate).toBe(RATE);
    expect(chunk.numberOfChannels).toBe(channels);
    expect(chunk.numberOfFrames).toBeGreaterThan(0);
    expect(chunk.numberOfFrames).toBeLessThanOrEqual(4096);
    expect(chunk.planes).toHaveLength(channels);
    for (const plane of chunk.planes)
      expect(plane.length).toBe(chunk.numberOfFrames);
    frame += chunk.numberOfFrames;
  }
  expect(frame).toBe(end);
}

function expectClosed(f: ReturnType<typeof fixture>, count = f.samples.length) {
  expect(mock.dispose).toHaveBeenCalledOnce();
  expect(f.iterator.return).toHaveBeenCalledOnce();
  for (const sample of f.samples.slice(0, count))
    expect(sample.close).toHaveBeenCalledOnce();
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("native AAC source timeline", () => {
  it.each([1, 2])(
    "emits dense owned planar PCM for %i channel(s)",
    async (channels) => {
      const f = fixture({ channels });
      const source = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      });
      expect(mock.audioSink).not.toHaveBeenCalled();
      const chunks: NativeAudioChunk[] = [];
      const progress = vi.fn();
      const stats = await source.decode(
        (chunk) => {
          chunks.push(chunk);
        },
        { onProgress: progress },
      );
      expectDense(chunks, 0, 2048, channels);
      expect(collect(chunks).slice(1020, 1028)).toEqual([
        1021, 1022, 1023, 1024, 10001, 10002, 10003, 10004,
      ]);
      if (channels === 2)
        expect(collect(chunks, 1).slice(0, 3)).toEqual([
          100001, 100002, 100003,
        ]);
      expect(stats).toMatchObject({
        outputFrames: 2048,
        insertedSilenceFrames: 0,
        decodedSamples: 2,
        closedSamples: 2,
        maxChunkFrames: 1024,
      });
      expect(progress.mock.calls.map(([value]) => value.sourceFrame)).toEqual([
        0, 1024,
      ]);
      expect(source.metadata).toMatchObject({
        codec: "aac-lc",
        sampleRate: RATE,
        numberOfChannels: channels,
        totalFrames: 2048,
        trackId: 7,
      });
      expectClosed(f);
      source.dispose();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it("preserves initial, internal, and trailing silence without a full-source chunk", async () => {
    const f = fixture({ starts: [8192, 10240], durationFrames: 20000 });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode((chunk) => {
      chunks.push(chunk);
    });
    expectDense(chunks, 0, 20000);
    const pcm = collect(chunks);
    expect(pcm.slice(0, 8192).every((value) => value === 0)).toBe(true);
    expect(pcm.slice(8192, 8195)).toEqual([1, 2, 3]);
    expect(pcm.slice(9216, 10240).every((value) => value === 0)).toBe(true);
    expect(pcm.slice(10240, 10243)).toEqual([10001, 10002, 10003]);
    expect(pcm.slice(11264).every((value) => value === 0)).toBe(true);
    expect(stats.insertedSilenceFrames).toBe(17952);
    expect(stats.maxChunkFrames).toBe(4096);
    expect(stats.packetClock.gapFrames).toBe(1024);
    expectClosed(f);
  });

  it("clips negative priming and a short media edit without applying its offset twice", async () => {
    const f = fixture({
      starts: [-512, 512, 1536, 2560],
      durationFrames: 4096,
      presentation: {
        presentationEnd: 1536 / RATE,
        mediaTimeOffset: -512 / RATE,
        hasEdit: true,
      },
    });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode((chunk) => {
      chunks.push(chunk);
    });
    const pcm = collect(chunks);
    expectDense(chunks, 0, 4096);
    expect(pcm.slice(0, 3)).toEqual([513, 514, 515]);
    expect(pcm.slice(510, 516)).toEqual([
      1023, 1024, 10001, 10002, 10003, 10004,
    ]);
    expect(pcm[1535]).toBe(11024);
    expect(pcm.slice(1536).every((value) => value === 0)).toBe(true);
    expect(stats.stoppedAtPresentationEnd).toBe(true);
    expectClosed(f, 2);
    expect(f.samples[2].close).not.toHaveBeenCalled();
    expect(f.samples[3].close).not.toHaveBeenCalled();
  });

  it("honors a leading empty edit and clips a packet at the presentation endpoint", async () => {
    const f = fixture({
      starts: [0, 1024, 2048],
      durationFrames: 4096,
      presentation: {
        presentationStart: 512 / RATE,
        presentationEnd: 1792 / RATE,
        mediaTimeOffset: 512 / RATE,
        hasEdit: true,
      },
    });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode((chunk) => {
      chunks.push(chunk);
    });
    const pcm = collect(chunks);
    expect(pcm.slice(0, 512).every((value) => value === 0)).toBe(true);
    expect(pcm.slice(512, 515)).toEqual([513, 514, 515]);
    expect(pcm[1791]).toBe(10768);
    expect(pcm.slice(1792).every((value) => value === 0)).toBe(true);
    expect(stats.insertedSilenceFrames).toBe(2816);
    expectDense(chunks, 0, 4096);
    expectClosed(f, 2);
  });

  it("skips what a joined recording says twice", async () => {
    // The third packet lies over the second one, all but its last frame.
    const f = fixture({
      starts: [0, 1024, 1025, 2049],
      durationFrames: 3073,
    });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode((chunk) => {
      chunks.push(chunk);
    });
    expectDense(chunks, 0, 3073);
    const pcm = collect(chunks);
    expect(pcm.slice(2046, 2051)).toEqual([11023, 11024, 21024, 30001, 30002]);
    expect(stats.insertedSilenceFrames).toBe(0);
    expectClosed(f);
  });

  it("returns a selected source range with exact clipping across a packet gap", async () => {
    const f = fixture({ starts: [0, 2048], durationFrames: 4096 });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode(
      (chunk) => {
        chunks.push(chunk);
      },
      { startTime: 768 / RATE, endTime: 2304 / RATE },
    );
    const pcm = collect(chunks);
    expectDense(chunks, 768, 2304);
    expect(pcm.slice(0, 3)).toEqual([769, 770, 771]);
    expect(pcm.slice(256, 1280).every((value) => value === 0)).toBe(true);
    expect(pcm.slice(-3)).toEqual([10254, 10255, 10256]);
    expect(stats).toMatchObject({
      startFrame: 768,
      endFrame: 2304,
      outputFrames: 1536,
      insertedSilenceFrames: 1024,
    });
    expectClosed(f);
  });

  it("starts decoding shortly before what is heard, and again after a skipped stretch", async () => {
    // Eight seconds and a bit, with a second of silence before the last one.
    const seam = 7168;
    const starts = Array.from({ length: 64 }, (_, index) =>
      index < 56 ? index * PACKET_FRAMES : index * PACKET_FRAMES + seam,
    );
    const f = fixture({ starts, durationFrames: 64 * PACKET_FRAMES + seam });
    const near = (time: number) =>
      f.packets.findLast(({ timestamp }) => timestamp <= time)!;
    mock.keyPacket.mockImplementation(async (time: number) => near(time));
    const closed: number[] = [];
    mock.samples.mockImplementation((from = 0) => {
      const { index: first, timestamp } = near(from);
      let next = first;
      return {
        next: async () => {
          if (next === f.samples.length) return { done: true };
          // Decoders count on from the first packet they were given.
          f.samples[next].timestamp =
            timestamp + ((next - first) * PACKET_FRAMES) / RATE;
          return { value: f.samples[next++], done: false };
        },
        return: async () => {
          closed.push(first);
          return { done: true };
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const end = 64 * PACKET_FRAMES + seam;
    const stats = await source.decode((chunk) => void chunks.push(chunk), {
      startTime: 3,
      endTime: end / RATE,
      skip: [[3.5, 6.5]],
    });
    const heard = new Map(
      chunks.flatMap(({ startFrame, planes }) =>
        Array.from(planes[0], (value, index) => [startFrame + index, value]),
      ),
    );
    // Every value names its packet and its place in there.
    const expected = (frame: number) => {
      const index = starts.findLastIndex((start) => start <= frame);
      const place = frame - starts[index];
      return place < PACKET_FRAMES ? 1 + index * 10000 + place : 0;
    };
    const wanted = [
      ...Array.from({ length: 0.5 * RATE }, (_, index) => 3 * RATE + index),
      ...Array.from({ length: end - 6.5 * RATE }, (_, at) => 6.5 * RATE + at),
    ];
    expect([...heard.keys()]).toEqual(wanted);
    expect([...heard.values()]).toEqual(wanted.map(expected));
    // Packets last 128 ms here, and a tenth of a second is there to warm up.
    expect(closed).toEqual([22, 50]);
    expect(stats.outputFrames).toBe(wanted.length);
    expect(stats.packetClock.gapFrames).toBe(seam);
    expect(stats.decodedSamples).toBeLessThan(25);
    expect(stats.closedSamples).toBe(stats.decodedSamples);
    expect(mock.dispose).toHaveBeenCalledOnce();
  });

  it("emits only silence without opening a decoder when the range precedes the media edit", async () => {
    const f = fixture({ presentation: { presentationStart: 1024 / RATE } });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode(
      (chunk) => {
        chunks.push(chunk);
      },
      { endTime: 512 / RATE },
    );
    expectDense(chunks, 0, 512);
    expect(collect(chunks)).toEqual(Array(512).fill(0));
    expect(stats.decodedSamples).toBe(0);
    expect(mock.audioSink).not.toHaveBeenCalled();
    expect(mock.dispose).toHaveBeenCalledOnce();
  });

  it("accepts a truncated final AAC output and pads the remaining source tail", async () => {
    const f = fixture({ lastFrames: 128 });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const chunks: NativeAudioChunk[] = [];
    const stats = await source.decode((chunk) => {
      chunks.push(chunk);
    });
    expect(collect(chunks)[1151]).toBe(10128);
    expect(
      collect(chunks)
        .slice(1152)
        .every((value) => value === 0),
    ).toBe(true);
    expect(stats.insertedSilenceFrames).toBe(896);
    expectClosed(f);
  });

  it.each([
    ["presentation endpoint", "throws"],
    ["presentation endpoint", "stalls"],
    ["selected range", "throws"],
    ["selected range", "stalls"],
  ] as const)(
    "finishes at the %s without requesting a subsequent sample that %s",
    async (endpoint, failure) => {
      const isEdit = endpoint === "presentation endpoint";
      const f = fixture({
        starts: [0, 1024, 2048],
        durationFrames: 4096,
        presentation: isEdit
          ? { presentationEnd: 1536 / RATE, hasEdit: true }
          : {},
      });
      const controller = new AbortController();
      const source = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
        signal: controller.signal,
      });
      f.iterator.next
        .mockResolvedValueOnce({ value: f.samples[0], done: false })
        .mockResolvedValueOnce({ value: f.samples[1], done: false })
        .mockImplementation(() => {
          if (failure === "throws")
            throw new Error("Read beyond completed range");
          return new Promise(() => {});
        });
      // Turn an unwanted hanging read into a useful bounded test failure.
      const timeout = setTimeout(() => {
        controller.abort(
          new Error("Decoder requested data after range completion"),
        );
      }, 250);
      const chunks: NativeAudioChunk[] = [];
      try {
        const stats = await source.decode(
          (chunk) => {
            chunks.push(chunk);
          },
          isEdit ? {} : { endTime: 1536 / RATE },
        );
        expect(stats.decodedSamples).toBe(2);
        expect(stats.closedSamples).toBe(2);
        expect(stats.stoppedAtPresentationEnd).toBe(true);
        expect(f.iterator.next).toHaveBeenCalledTimes(2);
        expectDense(chunks, 0, isEdit ? 4096 : 1536);
        expect(collect(chunks)[1535]).toBe(10512);
        if (isEdit) {
          expect(collect(chunks).slice(1536)).toEqual(Array(2560).fill(0));
          expect(stats.insertedSilenceFrames).toBe(2560);
        }
        expectClosed(f, 2);
        expect(f.samples[2].close).not.toHaveBeenCalled();
      } finally {
        clearTimeout(timeout);
        source.dispose();
      }
    },
  );
});

describe("native audio preflight and limits", () => {
  it.each([
    [
      "container",
      (f: ReturnType<typeof fixture>) => {
        void f;
        mock.canRead.mockResolvedValue(false);
      },
    ],
    [
      "codec",
      (f: ReturnType<typeof fixture>) =>
        f.track.getCodec.mockResolvedValue("opus"),
    ],
    [
      "channels",
      (f: ReturnType<typeof fixture>) =>
        f.track.getNumberOfChannels.mockResolvedValue(6),
    ],
    [
      "sample-rate",
      (f: ReturnType<typeof fixture>) =>
        f.track.getSampleRate.mockResolvedValue(24000),
    ],
    [
      "codec-configuration",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue(null),
    ],
    [
      "packet-geometry",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue({
          ...aacConfig(1),
          description: new Uint8Array(),
        }),
    ],
    [
      "decoder",
      (f: ReturnType<typeof fixture>) =>
        f.track.canDecode.mockResolvedValue(false),
    ],
  ] as const)(
    "classifies ordinary unsupported %s before native decoding",
    async (code, configure) => {
      const f = fixture();
      configure(f);
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(NativeAudioUnsupportedError);
      expect(error).toMatchObject({ code });
      expect(mock.audioSink).not.toHaveBeenCalled();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it("keeps an unsafe MP4 edit error terminal even when incremental decoding is unavailable", async () => {
    const f = fixture();
    f.track.canDecode.mockResolvedValue(false);
    const error = new Mp4PresentationError(
      "Repeated, reordered, or trailing edits are not supported.",
    );
    mock.presentation.mockRejectedValue(error);
    await expect(
      openNativeAudioSource(sourceBlob, { duration: f.duration }),
    ).rejects.toBe(error);
    expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
    expect(f.track.canDecode).not.toHaveBeenCalled();
    expect(mock.dispose).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "24 kHz audio",
      (f: ReturnType<typeof fixture>) =>
        f.track.getSampleRate.mockResolvedValue(24000),
    ],
    [
      "six audio channels",
      (f: ReturnType<typeof fixture>) =>
        f.track.getNumberOfChannels.mockResolvedValue(6),
    ],
    [
      "unavailable codec configuration",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue(null),
    ],
    [
      "unsupported AAC packet geometry",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue({
          ...aacConfig(1),
          description: new Uint8Array(),
        }),
    ],
  ] as const)(
    "keeps unsafe MP4 edits terminal before considering fallback for %s",
    async (_, configure) => {
      const f = fixture();
      configure(f);
      const error = new Mp4PresentationError(
        "Repeated, reordered, or trailing edits are not supported.",
      );
      mock.presentation.mockRejectedValue(error);
      await expect(
        openNativeAudioSource(sourceBlob, { duration: f.duration }),
      ).rejects.toBe(error);
      expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
      expect(mock.presentation).toHaveBeenCalledOnce();
      expect(mock.audioSink).not.toHaveBeenCalled();
      expect(mock.packetSink).not.toHaveBeenCalled();
      expect(f.track.canDecode).not.toHaveBeenCalled();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [
      "24 kHz audio",
      (f: ReturnType<typeof fixture>) =>
        f.track.getSampleRate.mockResolvedValue(24000),
    ],
    [
      "six audio channels",
      (f: ReturnType<typeof fixture>) =>
        f.track.getNumberOfChannels.mockResolvedValue(6),
    ],
    [
      "unavailable codec configuration",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue(null),
    ],
    [
      "unsupported AAC packet geometry",
      (f: ReturnType<typeof fixture>) =>
        f.track.getDecoderConfig.mockResolvedValue({
          ...aacConfig(1),
          description: new Uint8Array(),
        }),
    ],
    [
      "unavailable native AAC decoder",
      (f: ReturnType<typeof fixture>) =>
        f.track.canDecode.mockResolvedValue(false),
    ],
  ] as const)(
    "rejects a delayed presentation instead of losing its audio offset in fallback for %s",
    async (_, configure) => {
      const f = fixture({
        durationFrames: 8192,
        presentation: {
          presentationStart: 1024 / RATE,
          mediaTimeOffset: 1024 / RATE,
          hasEdit: true,
        },
      });
      configure(f);
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
      expect(error).toMatchObject({
        message:
          "This source has an audio offset that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.",
      });
      expect(mock.presentation).toHaveBeenCalledOnce();
      expect(mock.audioSink).not.toHaveBeenCalled();
      expect(mock.packetSink).not.toHaveBeenCalled();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["shortened media edit", { presentationEnd: 1024 / RATE, hasEdit: true }],
    ["unknown stored duration", { mediaDuration: null, hasEdit: true }],
  ] satisfies [string, Partial<Mp4AudioPresentation>][])(
    "keeps an unsupported sample rate terminal for a %s",
    async (_, presentation) => {
      const f = fixture({ presentation });
      f.track.getSampleRate.mockResolvedValue(24000);
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
      expect(error).toMatchObject({
        message:
          "This source has an audio edit that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.",
      });
      expect(mock.audioSink).not.toHaveBeenCalled();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it.each([0, 1 / RATE])(
    "allows compatibility decoding for ordinary AAC priming within metadata tolerance (%f seconds)",
    async (rounding) => {
      const f = fixture({
        starts: [-512, 512],
        presentation: {
          hasEdit: true,
          mediaTimeOffset: -512 / RATE,
          presentationEnd: 1536 / RATE - rounding,
        },
      });
      f.track.getSampleRate.mockResolvedValue(24000);
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(NativeAudioUnsupportedError);
      expect(error).toMatchObject({ code: "sample-rate" });
      expect(mock.presentation).toHaveBeenCalledOnce();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [2, true],
    [3, false],
  ] as const)(
    "uses the exact combined metadata tolerance for a %i-tick endpoint difference (fallback: %s)",
    async (shorteningTicks, fallback) => {
      // Binary-exact timestamps distinguish equality at the two-timescale
      // tolerance from a real edit one tick beyond it without float ambiguity.
      const timescale = 8192;
      const presentationEnd = 0.25 - shorteningTicks / timescale;
      const f = fixture({
        durationFrames: RATE,
        presentation: {
          movieTimescale: timescale,
          mediaTimescale: timescale,
          mediaDuration: 0.5,
          mediaTimeOffset: -0.25,
          presentationEnd,
          trackDuration: presentationEnd,
          hasEdit: true,
        },
      });
      f.track.getTimeResolution.mockResolvedValue(timescale);
      f.track.getSampleRate.mockResolvedValue(24000);
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      if (fallback) {
        expect(error).toBeInstanceOf(NativeAudioUnsupportedError);
        expect(error).toMatchObject({ code: "sample-rate" });
      } else {
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
        expect(error).toMatchObject({
          message:
            "This source has an audio edit that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.",
        });
      }
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it("passes selected track, cancellation, and caller byte limit to the bounded presentation parser", async () => {
    const f = fixture();
    const controller = new AbortController();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
      signal: controller.signal,
      maxSourceBytes: 200 * 1024 * 1024,
      maxDurationSeconds: 3600,
    });
    expect(mock.input).toHaveBeenCalledWith(
      expect.objectContaining({ formats: [{ name: "MP4-only" }] }),
    );
    expect(mock.blob).toHaveBeenCalledWith(
      sourceBlob,
      expect.objectContaining({ maxCacheSize: 8 * 1024 * 1024 }),
    );
    const options = mock.presentation.mock.calls[0][1];
    expect(options).toMatchObject({
      trackId: 7,
      timeResolution: RATE,
      maxSourceBytes: 200 * 1024 * 1024,
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    source.dispose();
    expect(options.signal.aborted).toBe(true);
  });

  it.each([
    { maxSourceBytes: 0 },
    { maxSourceBytes: 1.5 },
    { maxSourceBytes: 501 * 1024 * 1024 },
    { maxDurationSeconds: 0 },
    { maxDurationSeconds: Number.NaN },
    { maxDurationSeconds: 86401 },
  ])(
    "rejects invalid caller limits before opening a source: %j",
    async (limits) => {
      await expect(
        openNativeAudioSource(sourceBlob, { duration: 1, ...limits }),
      ).rejects.toThrow("caller limits");
      expect(mock.input).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new Blob(), { duration: 1 }, "byte limit"],
    [sourceBlob, { duration: 1, maxSourceBytes: 15 }, "byte limit"],
    [sourceBlob, { duration: 0 }, "duration limit"],
    [sourceBlob, { duration: Number.NaN }, "duration limit"],
    [sourceBlob, { duration: 1201 }, "duration limit"],
    [sourceBlob, { duration: 2, maxDurationSeconds: 1 }, "duration limit"],
  ] satisfies [Blob, NativeAudioSourceOptions, string][])(
    "rejects out-of-budget source before parsing",
    async (blob, options, message) => {
      await expect(openNativeAudioSource(blob, options)).rejects.toThrow(
        message,
      );
      expect(mock.input).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["unknown endpoint", { presentationEnd: null }],
    ["endpoint far beyond duration", { presentationEnd: 2 }],
    ["empty presentation", { presentationStart: 1 }],
    ["excess stored media", { mediaDuration: 1202 }],
  ] satisfies [string, Partial<Mp4AudioPresentation>][])(
    "rejects unsafe presentation metadata: %s",
    async (_, presentation) => {
      const f = fixture({ presentation });
      const error = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      }).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(NativeAudioUnsupportedError);
      expect(mock.audioSink).not.toHaveBeenCalled();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it("does not open any resources for an already cancelled source", async () => {
    const controller = new AbortController();
    const reason = new Error("already cancelled");
    controller.abort(reason);
    await expect(
      openNativeAudioSource(sourceBlob, {
        duration: 1,
        signal: controller.signal,
      }),
    ).rejects.toBe(reason);
    expect(mock.input).not.toHaveBeenCalled();
  });
});

describe("native audio ownership and failures", () => {
  it("closes a sample returned after cancellation has already won a pending decoder read", async () => {
    const f = fixture();
    const controller = new AbortController();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
      signal: controller.signal,
    });
    const entered = deferred<void>();
    const next = deferred<{
      value: (typeof f.samples)[number];
      done: false;
    }>();
    f.iterator.next.mockImplementationOnce(() => {
      entered.resolve();
      return next.promise;
    });
    const consume = vi.fn();
    const observed = source.decode(consume).catch((reason: unknown) => reason);
    await entered.promise;
    const reason = new Error("cancel pending decoder read");
    controller.abort(reason);
    expect(await observed).toBe(reason);
    expect(mock.dispose).toHaveBeenCalledOnce();
    expect(f.iterator.return).toHaveBeenCalledOnce();
    expect(f.samples[0].close).not.toHaveBeenCalled();
    next.resolve({ value: f.samples[0], done: false });
    await Promise.resolve();
    await Promise.resolve();
    expect(f.samples[0].close).toHaveBeenCalledOnce();
    expect(consume).not.toHaveBeenCalled();
  });

  it("closes immediately when cancellation wins an opening metadata request", async () => {
    const f = fixture();
    const controller = new AbortController();
    const started = deferred<void>();
    const metadata = deferred<Mp4AudioPresentation>();
    mock.presentation.mockImplementationOnce(() => {
      started.resolve();
      return metadata.promise;
    });
    const observed = openNativeAudioSource(sourceBlob, {
      duration: f.duration,
      signal: controller.signal,
    }).catch((reason: unknown) => reason);
    await started.promise;
    const reason = new Error("cancel during metadata read");
    controller.abort(reason);
    expect(await observed).toBe(reason);
    expect(mock.dispose).toHaveBeenCalledOnce();
    expect(mock.audioSink).not.toHaveBeenCalled();
    metadata.reject(new Error("late metadata failure"));
    await Promise.resolve();
  });

  it("closes a just-returned sample when cancellation lands before the guarded read resumes", async () => {
    const f = fixture();
    const controller = new AbortController();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
      signal: controller.signal,
    });
    const entered = deferred<void>();
    const next = deferred<{
      value: (typeof f.samples)[number];
      done: false;
    }>();
    f.iterator.next.mockImplementationOnce(() => {
      entered.resolve();
      return next.promise;
    });
    const consume = vi.fn();
    const observed = source.decode(consume).catch((reason: unknown) => reason);
    await entered.promise;
    const reason = new Error("cancel between ownership and guarded resume");
    next.resolve({ value: f.samples[0], done: false });
    // The pending read's ownership handler runs first; this cancellation then
    // occurs before its awaited continuation is allowed to inspect the sample.
    queueMicrotask(() => controller.abort(reason));
    expect(await observed).toBe(reason);
    expectClosed(f, 1);
    expect(consume).not.toHaveBeenCalled();
  });

  it.each(["reject", "throw"] as const)(
    "closes a held sample, iterator, and input when a consumer %ss",
    async (failure) => {
      const f = fixture();
      const source = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      });
      const reason = new Error("consumer failed");
      await expect(
        source.decode(() => {
          if (failure === "throw") throw reason;
          return Promise.reject(reason);
        }),
      ).rejects.toBe(reason);
      expectClosed(f, 1);
      expect(f.iterator.next).toHaveBeenCalledOnce();
      expect(f.samples[1].close).not.toHaveBeenCalled();
    },
  );

  it.each(["abort", "dispose"] as const)(
    "%s interrupts a blocked consumer and releases native ownership",
    async (action) => {
      const f = fixture();
      const controller = new AbortController();
      const source = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
        signal: controller.signal,
      });
      const entered = deferred<void>();
      const blocked = deferred<void>();
      const decode = source.decode(() => {
        entered.resolve();
        return blocked.promise;
      });
      const observed = decode.catch((reason: unknown) => reason);
      await entered.promise;
      expect(f.samples[0].close).not.toHaveBeenCalled();
      expect(f.iterator.next).toHaveBeenCalledOnce();
      const reason = new Error("cancel during callback");
      if (action === "abort") controller.abort(reason);
      else source.dispose();
      const error = await observed;
      if (action === "abort") expect(error).toBe(reason);
      else expect(error).toMatchObject({ name: "AbortError" });
      expectClosed(f, 1);
      expect(mock.dispose.mock.invocationCallOrder[0]).toBeLessThan(
        f.iterator.return.mock.invocationCallOrder[0],
      );
      blocked.reject(new Error("late abandoned callback rejection"));
      await Promise.resolve();
      source.dispose();
      expect(mock.dispose).toHaveBeenCalledOnce();
    },
  );

  it("forwards asynchronous source failures while a consumer is blocked", async () => {
    const f = fixture();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const entered = deferred<void>();
    const blocked = deferred<void>();
    const observed = source
      .decode(() => {
        entered.resolve();
        return blocked.promise;
      })
      .catch((reason: unknown) => reason);
    await entered.promise;
    const reason = new Error("source read failed");
    mock.blob.mock.calls[0][1].handleUnhandledError(reason);
    expect(await observed).toBe(reason);
    expectClosed(f, 1);
    blocked.resolve();
  });

  it("rejects overlapping and repeated decodes without disturbing the active consumer", async () => {
    const f = fixture();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    const entered = deferred<void>();
    const blocked = deferred<void>();
    let callbacks = 0;
    const decode = source.decode(() => {
      if (++callbacks === 1) {
        entered.resolve();
        return blocked.promise;
      }
    });
    await entered.promise;
    await expect(source.decode(() => {})).rejects.toThrow(
      "one sequential decode",
    );
    expect(mock.dispose).not.toHaveBeenCalled();
    blocked.resolve();
    await decode;
    await expect(source.decode(() => {})).rejects.toThrow(
      "one sequential decode",
    );
    expectClosed(f);
  });

  it("allows a corrected range after validation fails before decoding", async () => {
    const f = fixture();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    await expect(source.decode(() => {}, { startTime: -1 })).rejects.toThrow(
      "valid native audio range",
    );
    expect(mock.audioSink).not.toHaveBeenCalled();
    expect(mock.dispose).not.toHaveBeenCalled();
    await source.decode(() => {});
    expectClosed(f);
  });

  it("closes before rejecting a range that rounds to zero source frames", async () => {
    const f = fixture();
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    await expect(
      source.decode(() => {}, { endTime: 0.1 / RATE }),
    ).rejects.toThrow("no source frames");
    expect(mock.dispose).toHaveBeenCalledOnce();
    expect(mock.audioSink).not.toHaveBeenCalled();
  });

  it.each(["shape", "non-finite PCM", "packet mismatch", "progress"] as const)(
    "fails closed on %s",
    async (failure) => {
      const f = fixture();
      if (failure === "shape") f.samples[0].sampleRate = 16000;
      if (failure === "non-finite PCM")
        f.samples[0].copyTo.mockImplementation((plane) => {
          plane.fill(Number.NaN);
        });
      if (failure === "packet mismatch") f.samples[0].numberOfFrames = 512;
      const source = await openNativeAudioSource(sourceBlob, {
        duration: f.duration,
      });
      const chunks = vi.fn();
      await expect(
        source.decode(chunks, {
          onProgress:
            failure === "progress"
              ? () => {
                  throw new Error("progress callback failed");
                }
              : undefined,
        }),
      ).rejects.toThrow();
      expect(chunks).not.toHaveBeenCalled();
      expectClosed(f, 1);
    },
  );

  it("rejects missing decoded packets instead of treating lost audio as trailing silence", async () => {
    const f = fixture();
    f.iterator.next
      .mockResolvedValueOnce({ value: f.samples[0], done: false })
      .mockResolvedValueOnce({ value: undefined, done: true });
    const source = await openNativeAudioSource(sourceBlob, {
      duration: f.duration,
    });
    await expect(source.decode(() => {})).rejects.toThrow("fewer samples");
    expectClosed(f, 1);
  });
});
