import * as bunny from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PICTURES,
  SOUND,
  sidesOf,
  type Film,
} from "../src/lib/convert-commands";
import { inBlocks, openRawEncoder } from "../src/lib/raw-encoder";

type Bytes = Uint8Array<ArrayBuffer>;
/** Which formats this browser can write, as far as the tests are concerned. */
let writable: string[] = [];
type Seen = {
  time: number;
  seconds: number;
  size: number[];
  bytes: Bytes;
  color: VideoColorSpaceInit;
  isKey: boolean;
};
let seen: Seen[] = [];
let heard: { time: number; samples: number[]; channels: number }[] = [];
let configs: Record<string, unknown>[] = [];

class Pictures extends bunny.CustomVideoEncoder {
  static supports = () => true;
  init() {
    configs.push({ ...this.config });
  }
  async encode(
    sample: bunny.VideoSample,
    { keyFrame }: { keyFrame?: boolean },
  ) {
    const bytes = new Uint8Array(sample.allocationSize());
    await sample.copyTo(bytes);
    const { timestamp, duration, codedWidth, codedHeight, colorSpace } = sample;
    seen.push({
      ...{ time: timestamp, seconds: duration, bytes, isKey: !!keyFrame },
      size: [codedWidth, codedHeight],
      color: colorSpace.toJSON(),
    });
    this.onPacket(
      new bunny.EncodedPacket(
        new Uint8Array([0, 0, 0, 1, keyFrame ? 0x65 : 0x41]),
        keyFrame ? "key" : "delta",
        timestamp,
        duration,
      ),
      {
        decoderConfig: {
          codec: this.config.codec,
          codedWidth,
          codedHeight,
          ...(this.codec === "avc" && {
            description: new Uint8Array([
              ...[1, 0x42, 0, 30, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0, 30],
              ...[1, 0, 2, 0x68, 0xce],
            ]),
          }),
        },
      },
    );
  }
  flush() {}
  close() {}
}
class Sounds extends bunny.CustomAudioEncoder {
  static supports = () => true;
  init() {
    configs.push({ ...this.config });
  }
  encode(sample: bunny.AudioSample) {
    const { timestamp, duration, numberOfChannels } = sample;
    const samples = new Float32Array(sample.numberOfFrames * numberOfChannels);
    sample.copyTo(samples, { planeIndex: 0, format: "f32" });
    heard.push({
      ...{ time: timestamp, samples: [...samples] },
      channels: numberOfChannels,
    });
    this.onPacket(
      new bunny.EncodedPacket(new Uint8Array(20), "key", timestamp, duration),
      {
        decoderConfig: {
          codec: this.config.codec,
          ...{ numberOfChannels, sampleRate: 48_000 },
          description: new Uint8Array(
            this.codec === "aac"
              ? [0x11, 0x90]
              : [
                  ...[...("OpusHead" as string)].map((c) => c.charCodeAt(0)),
                  ...[1, numberOfChannels, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0],
                ],
          ),
        },
      },
    );
  }
  flush() {}
  close() {}
}
bunny.registerEncoder(Pictures);
bunny.registerEncoder(Sounds);
/** It remembers what a browser can do, which does not change elsewhere. */
const knows = async (codec: string) => writable.includes(codec);
const inThisBrowser = {
  ...bunny,
  ...{ canEncodeVideo: knows, canEncodeAudio: knows },
};
afterEach(() => {
  vi.restoreAllMocks();
  seen = [];
  heard = [];
  configs = [];
});

const film: Film = {
  picture: {
    track: 0,
    codec: "mpeg4",
    pixels: "yuv420p",
    width: 64,
    height: 36,
    rate: { pictures: 25, seconds: 1 },
    colors: {},
  },
  sound: { track: 1, codec: "mp3", channels: 2 },
  duration: 2,
  chapters: [],
};
const PICTURE_BYTES = (64 * 36 * 3) / 2;
/** Fifty pictures, of which everyone is a little different. */
const pictures = Uint8Array.from(
  { length: 50 * PICTURE_BYTES },
  (_, at) => (at * 31 + Math.floor(at / PICTURE_BYTES)) % 256,
);
const sound = Float32Array.from(
  { length: 10_000 * 2 },
  (_, at) => ((at % 97) - 48) / 100,
);
/** Hands something over in pieces that have nothing to do with its parts. */
async function handOver(
  take: (write: { data: Bytes; position: number }) => unknown,
  all: Bytes,
  size: number,
) {
  for (let position = 0; position < all.length; position += size)
    await take({ data: all.slice(position, position + size), position });
}
async function encode(changes: Partial<Film> = {}, onProgress = vi.fn()) {
  const encoder = await openRawEncoder(
    inThisBrowser,
    { ...film, ...changes },
    onProgress,
  );
  if (!encoder) return;
  await handOver(encoder.outputs[PICTURES], pictures, 10_007);
  if (encoder.outputs[SOUND])
    await handOver(encoder.outputs[SOUND], new Uint8Array(sound.buffer), 9_999);
  return encoder.finish();
}
async function partsOf(file: Blob) {
  const input = new bunny.Input({
    source: new bunny.BlobSource(file),
    formats: bunny.ALL_FORMATS,
  });
  const [picture, sound] = [
    await input.getPrimaryVideoTrack(),
    await input.getPrimaryAudioTrack(),
  ];
  return {
    kind: (await input.getFormat()).name,
    codecs: [await picture?.getCodec(), await sound?.getCodec()],
    duration: await input.computeDuration(),
  };
}

describe("pictures and sound that come without any format", () => {
  it("become a film with every one of them, at its time", async () => {
    writable = ["avc", "aac"];
    const file = await encode();
    expect(file!.type).toBe("video/mp4");
    expect(await partsOf(file!)).toEqual({
      kind: "MP4",
      codecs: ["avc", "aac"],
      duration: expect.closeTo(2, 3),
    });
    expect(seen).toHaveLength(50);
    seen.forEach(({ time, seconds, size, bytes, isKey }, index) => {
      expect(time).toBeCloseTo(index / 25, 6);
      expect(seconds).toBeCloseTo(1 / 25, 6);
      expect(size).toEqual([64, 36]);
      // An editor goes to and fro a lot.
      expect(isKey).toBe(index % 25 === 0);
      const from = index * PICTURE_BYTES;
      expect(
        Buffer.compare(bytes, pictures.subarray(from, from + PICTURE_BYTES)),
      ).toBe(0);
    });
    expect(seen[0].color).toMatchObject({
      primaries: "smpte170m",
      matrix: "smpte170m",
      fullRange: false,
    });
    // Also what was too little for a whole sample at the end.
    expect(heard.flatMap(({ samples }) => samples)).toEqual([...sound]);
    expect(heard.map(({ time }) => Math.round(time * 48_000))).toEqual([
      0, 4096, 8192,
    ]);
  });

  it("are written in the best format that this browser knows", async () => {
    writable = ["vp8", "vp9", "opus", "aac"];
    const file = await encode();
    expect(file!.type).toBe("video/webm");
    expect(await partsOf(file!)).toMatchObject({
      kind: "WebM",
      codecs: ["vp9", "opus"],
    });
    writable = ["avc", "vp9", "opus"];
    expect(await partsOf((await encode())!)).toMatchObject({
      kind: "MP4",
      codecs: ["avc", "opus"],
    });
    writable = ["vp8", "opus"];
    expect(await partsOf((await encode())!)).toMatchObject({
      kind: "WebM",
      codecs: ["vp8", "opus"],
    });
  });

  it("have all the quality that they need", async () => {
    writable = ["avc", "aac"];
    await encode();
    const [picture, sound] = [
      configs.find(({ width }) => width),
      configs.find(({ sampleRate }) => sampleRate),
    ];
    // A fifth of a bit for every pixel, thirty times a second.
    expect(picture).toMatchObject({ bitrate: 64 * 36 * 30 * 0.2 });
    expect(sound).toMatchObject({
      bitrate: 256_000,
      sampleRate: 48_000,
      numberOfChannels: 2,
    });
  });

  it("are left to somebody else where nothing can write them", async () => {
    for (const formats of [[], ["aac", "opus"], ["avc"], ["vp9", "aac"]]) {
      writable = formats;
      expect(await encode()).toBeUndefined();
    }
    // Without a sound, one of them is enough.
    writable = ["avc"];
    const silent = await encode({ sound: undefined });
    expect(await partsOf(silent!)).toMatchObject({
      codecs: ["avc", undefined],
    });
  });

  it("can have one side, or more than anybody hears", async () => {
    writable = ["avc", "aac"];
    for (const channels of [1, 6]) {
      heard = [];
      const track = { ...film.sound!, channels };
      await encode({ sound: track });
      expect(new Set(heard.map(({ channels }) => channels))).toEqual(
        new Set([sidesOf(track)]),
      );
    }
  });

  it("tell how far they are, if anybody knows how many there are", async () => {
    writable = ["avc", "aac"];
    const onProgress = vi.fn();
    await encode({ duration: 1.9 }, onProgress);
    const shares = onProgress.mock.calls.map(([share]) => share as number);
    expect(shares).toHaveLength(50);
    expect(shares[24]).toBeCloseTo(1 / 1.9, 6);
    expect(shares.at(-1)).toBe(1);
    const unknown = vi.fn();
    expect(await encode({ duration: undefined }, unknown)).toBeDefined();
    expect(unknown).not.toHaveBeenCalled();
  });

  it("are not kept once they are written", async () => {
    writable = ["avc", "aac"];
    const kinds = [
      [bunny.VideoSample, bunny.VideoSampleSource, 50],
      [bunny.AudioSample, bunny.AudioSampleSource, 3],
    ] as const;
    const spies = kinds.map(([Sample, Source, count]) => ({
      closed: vi.spyOn(Sample.prototype, "close"),
      added: vi.spyOn(
        Source.prototype as { add: (sample: object) => void },
        "add",
      ),
      count,
    }));
    await encode();
    for (const { closed, added, count } of spies) {
      const samples = added.mock.calls.map(([sample]) => sample);
      expect(samples).toHaveLength(count);
      // Nothing but closing one lets go of its picture.
      for (const sample of samples)
        expect(closed.mock.contexts).toContain(sample);
    }
  });

  it("are no film if there is not a single picture", async () => {
    writable = ["avc", "aac"];
    const encoder = (await openRawEncoder(inThisBrowser, film, vi.fn()))!;
    await handOver(encoder.outputs[PICTURES], pictures.slice(0, 100), 40);
    expect(await encoder.finish()).toBeUndefined();
    encoder.close();
  });

  it("can be given up in the middle, and are done only once", async () => {
    writable = ["avc", "aac"];
    const cancel = vi.spyOn(bunny.Output.prototype, "cancel");
    const encoder = (await openRawEncoder(inThisBrowser, film, vi.fn()))!;
    await handOver(encoder.outputs[PICTURES], pictures, PICTURE_BYTES);
    encoder.close();
    expect(cancel).toHaveBeenCalledOnce();
    const other = (await openRawEncoder(inThisBrowser, film, vi.fn()))!;
    await handOver(other.outputs[PICTURES], pictures, PICTURE_BYTES);
    await other.finish();
    other.close();
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("blocks out of pieces", () => {
  it("are whole, and wait for each other", async () => {
    const taken: Uint8Array[] = [];
    let isBusy = false;
    const blocks = inBlocks(3, async (block) => {
      expect(isBusy).toBe(false);
      isBusy = true;
      await new Promise((resolve) => setTimeout(resolve));
      isBusy = false;
      taken.push(block);
    });
    for (const piece of [[1], [], [2, 3, 4], [5, 6, 7, 8, 9, 10], [11]])
      await blocks.add(new Uint8Array(piece));
    // Whoever has taken one can go on with it as long as it takes.
    expect(taken.map((block) => [...block])).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]);
    expect([...blocks.rest()]).toEqual([10, 11]);
  });
});
