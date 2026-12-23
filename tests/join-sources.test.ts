import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CustomAudioEncoder,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
  registerEncoder,
  WebMOutputFormat,
  type AudioSample,
  type Rotation,
} from "mediabunny";
import { describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import { encodingOf as encodingOfFilm } from "../src/lib/join-pictures";
import { canCopy } from "../src/lib/join-plan";
import { joinSources, lookInto, type Joining } from "../src/lib/join-sources";

type Picture = { time: number; key?: boolean };
type Making = {
  codec?: "avc" | "vp9";
  width?: number;
  height?: number;
  rotation?: Rotation;
  /** In the order in which they are stored. */
  pictures?: Picture[];
  rate?: number;
  /** What the pictures are made of, to tell them apart later. */
  content?: number;
  /** Says how an encoder was set up. */
  setup?: number;
};
/** Ten pictures in one second. */
const steady: Picture[] = Array.from({ length: 10 }, (_, index) => ({
  time: index / 10,
  key: index % 5 === 0,
}));

/** A film without sound. Nothing can be seen in it, but it has all its times. */
async function film({
  codec = "avc",
  width = 64,
  height = 36,
  rotation = 0,
  pictures = steady,
  rate = 10,
  content = 1,
  setup = 0xce,
}: Making = {}): Promise<Blob> {
  const target = new BufferTarget();
  const format =
    codec === "avc" ? new Mp4OutputFormat() : new WebMOutputFormat();
  const output = new Output({ format, target });
  const video = new EncodedVideoPacketSource(codec);
  output.addVideoTrack(video, { rotation });
  await output.start();
  const decoderConfig = {
    codec: codec === "avc" ? "avc1.42001e" : "vp09.00.10.08",
    codedWidth: width,
    codedHeight: height,
    ...(codec === "avc" && {
      description: new Uint8Array([
        ...[1, 0x42, 0, 30, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0, 30],
        ...[1, 0, 2, 0x68, setup],
      ]),
    }),
  };
  for (const [index, { time, key = false }] of pictures.entries()) {
    const unit = [key ? 0x65 : 0x41, content, index];
    const data = new Uint8Array(
      codec === "avc" ? [0, 0, 0, unit.length, ...unit] : unit,
    );
    await video.add(
      new EncodedPacket(data, key ? "key" : "delta", time, 1 / rate),
      { decoderConfig },
    );
  }
  await output.finalize();
  return new Blob([target.buffer!], { type: format.mimeType });
}
const source = (name: string, media: Blob, duration = 1): Joining => ({
  name,
  media,
  duration,
  width: 64,
  height: 36,
});
async function packetsOf(media: Blob) {
  const input = new Input({
    source: new BlobSource(media),
    formats: ALL_FORMATS,
  });
  const track = (await input.getPrimaryVideoTrack())!;
  const packets: EncodedPacket[] = [];
  for await (const packet of new EncodedPacketSink(track).packets())
    packets.push(packet);
  return { packets, track };
}
const options = () => ({
  signal: new AbortController().signal,
  onProgress: vi.fn(),
});

describe("looking into a video", () => {
  const encodingOf = async (making?: Making, duration?: number) =>
    (await lookInto(source("a.mp4", await film(making), duration))).encoding;

  it("finds out which ones were made in the same way", async () => {
    const usual = await encodingOf();
    expect(usual).toBeDefined();
    expect(await encodingOf({ content: 9, pictures: steady.slice(5) })).toBe(
      usual,
    );
    for (const other of [
      { width: 128, height: 72 },
      { rotation: 180 as const },
      { setup: 0xcf },
      { codec: "vp9" as const },
    ]) {
      const encoding = await encodingOf(other);
      expect(encoding).toBeDefined();
      expect(encoding).not.toBe(usual);
    }
  });

  it("keeps to the facts that are known already", async () => {
    const facts = await lookInto(source("a.mp4", await film(), 0.95));
    expect(facts).toMatchObject({ width: 64, height: 36, duration: 0.95 });
  });

  it("has nothing to look for in a recording of sound", async () => {
    const media = new Blob(["no video at all"]);
    const facts = await lookInto({
      ...source("a.mp3", media),
      audioOnly: true,
    });
    expect(facts).toEqual({ width: 64, height: 36, duration: 1 });
  });

  it.each<[string, Making, number]>([
    ["goes on after the end that players know", {}, 0.85],
    [
      "begins in the middle of something",
      { pictures: [{ time: -0.1, key: true }, ...steady.slice(1)] },
      1,
    ],
    [
      "shows something before its first complete picture",
      {
        pictures: [
          { time: 0.2, key: true },
          { time: 0 },
          { time: 0.1 },
          { time: 0.3 },
        ],
      },
      0.4,
    ],
  ])("does not move one that %s", async (_, making, duration) => {
    const encoding = await encodingOf(making, duration);
    expect(encoding).toBeUndefined();
    expect(canCopy([{ width: 1, height: 1, duration, encoding }])).toBe(false);
  });

  it("does not move one that has no complete picture to begin with", async () => {
    const whole = await film({ codec: "vp9" });
    const bytes = new Uint8Array(await whole.arrayBuffer());
    // The first block of the first cluster: its track, its time, its flags.
    const cluster = bytes.findIndex((_, at) =>
      [0x1f, 0x43, 0xb6, 0x75].every(
        (byte, index) => bytes[at + index] === byte,
      ),
    );
    const block = bytes.findIndex(
      (_, at) =>
        at > cluster &&
        [0x81, 0, 0, 0x80].every((byte, index) => bytes[at + index] === byte),
    );
    bytes[block + 3] = 0;
    const encodingOf = async (media: Blob) =>
      (await lookInto(source("a.webm", media))).encoding;
    expect(await encodingOf(whole)).toBeDefined();
    expect(await encodingOf(new Blob([bytes]))).toBeUndefined();
  });

  it("does move one whose pictures are stored in another order", async () => {
    const pictures = [
      { time: 0, key: true },
      { time: 0.3 },
      { time: 0.1 },
      { time: 0.2 },
    ];
    expect(await encodingOf({ pictures }, 0.4)).toBe(await encodingOf());
  });

  it("moves a part of a file only if it begins and ends like one", async () => {
    const all = await joinSources(
      [source("a.mp4", await film()), source("b.mp4", await film(), 1.5)],
      options(),
    );
    const bunny = await import("mediabunny");
    const { track } = await packetsOf(all);
    const encodingOfPart = (from: number, duration: number) =>
      encodingOfFilm(bunny, { name: "all", track, from, duration });
    const whole = await encodingOfPart(0, 2.5);
    expect(whole).toBeDefined();
    expect(await encodingOfPart(0, 1)).toBe(whole);
    expect(await encodingOfPart(1, 1.5)).toBe(whole);
    // Its last picture is seen until 2.0, or as long as somebody wants.
    expect(await encodingOfPart(1, 0.95)).toBe(whole);
    // In between, no picture is complete: neither the first one here,
    expect(await encodingOfPart(1.3, 1.2)).toBeUndefined();
    // nor that of what comes next.
    expect(await encodingOfPart(0, 1.3)).toBeUndefined();
    expect(await encodingOfPart(1, 0.3)).toBeUndefined();
    expect(await encodingOfPart(1, 0.85)).toBeUndefined();
  });

  it("says which file is not a video", async () => {
    const media = new Blob(["Dear diary, today I was at the beach."]);
    await expect(lookInto(source("Diary.mp4", media))).rejects.toThrow();
  });
});

describe("putting videos together", () => {
  it("moves their pictures without changing them", async () => {
    const { signal, onProgress } = options();
    const pictures = [
      { time: 0, key: true },
      { time: 0.3 },
      { time: 0.1 },
      { time: 0.2 },
    ];
    const joined = await joinSources(
      [
        source("a.mp4", await film({ content: 1 })),
        // Its length is not a whole number of milliseconds.
        source("b.mp4", await film({ content: 2, pictures }), 0.4004),
        source("c.mp4", await film({ content: 3 })),
      ],
      { signal, onProgress },
    );
    expect(joined.type).toBe("video/mp4");
    const { packets, track } = await packetsOf(joined);
    expect(await track.getCodec()).toBe("avc");
    expect(packets.map(({ data }) => data[5])).toEqual([
      ...Array(10).fill(1),
      ...Array(4).fill(2),
      ...Array(10).fill(3),
    ]);
    // Every one of them comes when it should, only the first of a video is
    // there a little earlier.
    const expected = [
      ...steady.map(({ time }) => time),
      ...[1 - 0.0002, 1.3, 1.1, 1.2],
      ...steady.map(({ time }) => 1.401 + (time || -0.0002)),
    ];
    packets.forEach(({ timestamp }, index) =>
      expect(Math.abs(timestamp - expected[index])).toBeLessThan(0.00003),
    );
    expect(packets.map(({ type }) => type === "key")).toEqual(
      [...steady, ...pictures, ...steady].map(({ key = false }) => key),
    );
    expect(await track.computeDuration()).toBeCloseTo(2.401, 3);
    const shares = onProgress.mock.calls.map(([share]) => share);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
  });

  it.each(["avc", "vp9"] as const)(
    "takes parts out of a file again, and others between them (%s)",
    async (codec) => {
      const [a, b, c, d] = await Promise.all(
        [1, 2, 3, 4].map((content) => film({ content, codec })),
      );
      // Its length is not a whole number of milliseconds.
      const all = await joinSources(
        [source("a", a, 0.9504), source("b", b), source("c", c, 0.9601)],
        options(),
      );
      const file = (from: number, duration: number): Joining => ({
        ...source("all", all, 2.912),
        part: { from, duration },
      });
      // The first two stay together, but come last.
      const joined = await joinSources(
        [file(1.951, 0.961), source("d", d, 0.95), file(0, 1.951)],
        options(),
      );
      const { packets, track } = await packetsOf(joined);
      const contents = [3, 4, 1, 2];
      expect(packets.map(({ data }) => data[codec === "avc" ? 5 : 1])).toEqual(
        contents.flatMap((content) => Array(10).fill(content)),
      );
      const starts = [0, 0.961, 1.911, 2.862];
      const expected = starts.flatMap((start) =>
        steady.map(({ time }) => start + (time || (start && -0.0002))),
      );
      // Times in WebM files are whole milliseconds.
      const exact = codec === "avc" ? 0.00005 : 0.0006;
      packets.forEach(({ timestamp }, index) =>
        expect(Math.abs(timestamp - expected[index])).toBeLessThan(exact),
      );
      expect(packets.map(({ type }) => type === "key")).toEqual(
        contents.flatMap(() => steady.map(({ key }) => key)),
      );
      // Nor do they say how long the last picture is seen.
      const end = codec === "avc" ? 3.862 : 3.762;
      expect(await track.computeDuration()).toBeCloseTo(end, 2);
    },
  );

  it("keeps the format and the way in which videos are turned", async () => {
    const web = await film({ codec: "vp9" });
    const joined = await joinSources(
      [source("a.webm", web), source("b.webm", web)],
      options(),
    );
    expect(joined.type).toBe("video/webm");
    const upright = await film({ rotation: 90 });
    const turned = await packetsOf(
      await joinSources(
        [source("a.mp4", upright), source("b.mp4", upright)],
        options(),
      ),
    );
    expect(await turned.track.getRotation()).toBe(90);
    expect(turned.packets).toHaveLength(20);
  });

  it("lets somebody make another sound for the same pictures", async () => {
    // Node has no encoder. This one only remembers what it gets.
    const heard: number[] = [];
    registerEncoder(
      class extends CustomAudioEncoder {
        static override supports = (
          codec: string,
          { numberOfChannels }: AudioEncoderConfig,
        ) => codec === "opus" && numberOfChannels === 1;
        init() {}
        encode(sample: AudioSample) {
          const plane = new Float32Array(sample.numberOfFrames);
          sample.copyTo(plane, { planeIndex: 0, format: "f32-planar" });
          heard.push(...plane);
          const { timestamp, duration } = sample;
          this.onPacket(
            new EncodedPacket(new Uint8Array(3), "key", timestamp, duration),
            {
              decoderConfig: {
                codec: "opus",
                sampleRate: 48_000,
                numberOfChannels: 1,
              },
            },
          );
        }
        flush() {}
        close() {}
      },
    );
    /** Something that counts its frames. */
    const counting = (frames: number, numberOfChannels = 1): AudioReader => ({
      metadata: { sampleRate: 48_000, numberOfChannels },
      async decode(consume) {
        for (let from = 0; from < frames; from += 4096) {
          const count = Math.min(4096, frames - from);
          await consume({
            startFrame: from,
            sampleRate: 48_000,
            numberOfChannels,
            numberOfFrames: count,
            planes: Array.from({ length: numberOfChannels }, () =>
              Float32Array.from(
                { length: count },
                (_, index) => (from + index) / frames,
              ),
            ),
          });
        }
      },
    });
    const change = vi.fn((_: AudioReader | undefined, seconds: number) =>
      counting(seconds * 48_000),
    );
    const plain = await film({ content: 7 });
    const joined = await joinSources([source("a.mp4", plain)], {
      ...options(),
      change,
    });
    // It was silent before.
    expect(change).toHaveBeenCalledExactlyOnceWith(undefined, 1);
    expect(heard).toHaveLength(48_000);
    expect(heard[24_000]).toBeCloseTo(0.5, 5);
    const { packets, track } = await packetsOf(joined);
    expect(packets.map(({ data }) => data[5])).toEqual(Array(10).fill(7));
    expect(packets.map(({ timestamp }) => timestamp)).toEqual(
      steady.map(({ time }) => expect.closeTo(time, 4)),
    );
    expect(await track.computeDuration()).toBeCloseTo(1, 3);
    const sound = await track.input.getPrimaryAudioTrack();
    expect(await sound?.computeDuration()).toBeCloseTo(1, 3);
    // Without any, there is none.
    const silent = await joinSources([source("a.mp4", plain)], {
      ...options(),
      change: () => undefined,
    });
    const { input } = (await packetsOf(silent)).track;
    expect(await input.getPrimaryAudioTrack()).toBeNull();
    // What cannot be written is no reason to go on without it.
    await expect(
      joinSources([source("a.mp4", plain)], {
        ...options(),
        change: (_, seconds) => counting(seconds * 48_000, 2),
      }),
    ).rejects.toThrow("This browser cannot write the sound of a video.");
  });

  it("puts the index of a file in front, where players look first", async () => {
    const part = await film();
    const joined = await joinSources(
      [source("a.mp4", part), source("b.mp4", part)],
      options(),
    );
    const text = new TextDecoder("latin1").decode(await joined.arrayBuffer());
    expect(text.indexOf("moov")).toBeGreaterThan(0);
    expect(text.indexOf("moov")).toBeLessThan(text.indexOf("mdat"));
  });

  it("can be called off", async () => {
    const part = await film();
    const parts = Array.from({ length: 20 }, () => source("a.mp4", part));
    const controller = new AbortController();
    const onProgress = vi.fn(() => controller.abort());
    await expect(
      joinSources(parts, { signal: controller.signal, onProgress }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).toHaveBeenCalledTimes(1);
  });

  it("says which of them cannot be read", async () => {
    const good = source("Good.mp4", await film());
    const broken = source("Broken.mp4", new Blob(["This is not a video."]));
    await expect(joinSources([good, broken], options())).rejects.toThrow(
      "This browser cannot read all of “Broken.mp4”. Save it as an H.264 MP4 file, or leave it out.",
    );
  });
});
