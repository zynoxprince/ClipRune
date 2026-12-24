import {
  ALL_FORMATS,
  BlobSource,
  EncodedPacketSink,
  Input,
  type EncodedPacket,
} from "mediabunny";
import { describe, expect, it, vi } from "vitest";
import { findMp3Frames, mp3FrameAt } from "@/lib/mp3-frames";
import { indexedMp3 } from "@/lib/mp3-index";

const letters = (text: string) => [...text].map((one) => one.charCodeAt(0));
/** The beginnings of frames, and how long they have to be. */
const KINDS = {
  stereo: { head: [0xff, 0xfb, 0x90, 0], size: 417, rate: 44_100, sides: 2 },
  mono: { head: [0xff, 0xfb, 0x94, 0xc0], size: 384, rate: 48_000, sides: 1 },
  second: { head: [0xff, 0xf3, 0x80, 0], size: 208, rate: 22_050, sides: 2 },
  phone: { head: [0xff, 0xe3, 0x28, 0xc0], size: 144, rate: 8_000, sides: 1 },
};
type Kind = keyof typeof KINDS;
/** A frame that can be told from all others. */
function frame(index: number, kind: Kind = "stereo", padded = false) {
  const { head, size } = KINDS[kind];
  const bytes = new Uint8Array(size + (padded ? 1 : 0));
  bytes.set(head);
  if (padded) bytes[2] |= 2;
  bytes.set([index & 255, index >> 8], 40);
  return bytes;
}
const frames = (count: number, kind?: Kind, from = 0) =>
  Array.from({ length: count }, (_, i) => frame(from + i, kind));
/** Encoders write one of these in front of the others. */
function about(name = "Info", kind: Kind = "stereo") {
  const bytes = frame(0, kind);
  // Behind what a frame says about its sides, which takes more or less room.
  bytes.set(
    letters(name),
    { stereo: 36, mono: 21, second: 21, phone: 13 }[kind],
  );
  return bytes;
}
/** Titles and covers, or whatever a program likes to put there. */
function tag(content: number | Uint8Array[], footer = false) {
  // Covers may well have something in them that looks like a frame.
  const parts =
    typeof content === "number"
      ? [Uint8Array.from({ length: content }, (_, i) => looksLikeOne[i % 4])]
      : content;
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const size = [length >> 21, length >> 14, length >> 7, length];
  const bytes = new Uint8Array(10 + length + (footer ? 10 : 0));
  const head = (name: string) => [
    ...[...letters(name), 4, 0, footer ? 0x10 : 0],
    ...size.map((part) => part & 127),
  ];
  bytes.set(head("ID3"));
  let at = 10;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  if (footer) bytes.set(head("3DI"), at);
  return bytes;
}
const looksLikeOne = KINDS.stereo.head;
const file = (...parts: Uint8Array<ArrayBuffer>[]) =>
  new Blob(parts, { type: "audio/mpeg" });

async function read(blob: Blob) {
  const input = new Input({
    source: new BlobSource(blob),
    formats: ALL_FORMATS,
  });
  const track = (await input.getPrimaryAudioTrack())!;
  const packets: EncodedPacket[] = [];
  for await (const packet of new EncodedPacketSink(track).packets())
    packets.push(packet);
  return {
    format: (await input.getFormat()).name,
    codec: await track.getCodec(),
    rate: await track.getSampleRate(),
    sides: await track.getNumberOfChannels(),
    packets: packets.map(({ timestamp, duration, data }) => ({
      at: +timestamp.toFixed(5),
      duration: +duration.toFixed(5),
      index: data[40] + data[41] * 256,
      size: data.length,
      begins: [...data.subarray(0, 2)],
    })),
  };
}
/** What was found in a file with an index of its own. */
async function indexed(...parts: Uint8Array<ArrayBuffer>[]) {
  const made = (await indexedMp3(file(...parts)))!;
  expect(made.type).toBe("audio/mp4");
  return read(made);
}
const numbers = (count: number, from = 0) =>
  Array.from({ length: count }, (_, index) => from + index);

describe("the frames of an MP3", () => {
  it("say how large they are, and what is in them", () => {
    for (const [kind, { size, rate, sides }] of Object.entries(KINDS)) {
      const bytes = frame(0, kind as Kind);
      const samples = rate > 30_000 ? 1_152 : 576;
      expect(mp3FrameAt(bytes, 0), kind).toEqual({
        ...{ size, rate, sides, samples },
      });
      expect(mp3FrameAt(frame(0, kind as Kind, true), 0)?.size).toBe(size + 1);
    }
  });

  it("are nothing else that only looks a little like them", () => {
    const [first, second, third, fourth] = KINDS.stereo.head;
    for (const head of [
      [0xfe, second, third, fourth],
      [first, 0xdb, third, fourth],
      // A version that does not exist, and the other two layers.
      [first, 0xeb, third, fourth],
      [first, 0xfd, third, fourth],
      [first, 0xff, third, fourth],
      // No bit rate, a wrong one, and a wrong sampling rate.
      [first, second, 0x00, fourth],
      [first, second, 0xf0, fourth],
      [first, second, 0x9c, fourth],
      // The end of a file.
      [first, second, third],
    ])
      expect(mp3FrameAt(new Uint8Array(head), 0), `${head}`).toBeUndefined();
  });
});

describe("an index for an MP3", () => {
  it.each(Object.keys(KINDS) as Kind[])(
    "finds every moment of it (%s)",
    async (kind) => {
      const parts = frames(100, kind);
      const { packets, ...facts } = await indexed(...parts);
      const { rate, sides, size } = KINDS[kind];
      expect(facts).toEqual({ format: "MP4", codec: "mp3", rate, sides });
      // Readers that go through all of it say the same.
      expect(packets).toEqual((await read(file(...parts))).packets);
      expect(packets).toHaveLength(100);
      const length = (rate > 30_000 ? 1_152 : 576) / rate;
      expect(packets[99]).toEqual({
        at: +(99 * length).toFixed(5),
        duration: +length.toFixed(5),
        ...{ index: 99, size },
        begins: KINDS[kind].head.slice(0, 2),
      });
    },
  );

  it("leaves out titles, covers and what only talks about the sound", async () => {
    for (const name of ["Info", "Xing"]) {
      const { packets } = await indexed(
        ...[tag(300), tag(200_000, true), about(name), ...frames(50)],
        new Uint8Array([...letters("TAG"), ...Array<number>(125).fill(32)]),
      );
      expect(packets.map(({ index }) => index)).toEqual(numbers(50));
    }
  });

  it("does not play what is in a tag", async () => {
    // Such as the jingle of a radio station, of more than two megabytes.
    const jingle = frames(5_200, "stereo", 1_000);
    const { packets } = await indexed(
      tag(jingle),
      tag(jingle.slice(0, 30), true),
      tag(jingle.slice(0, 30)),
      ...frames(20),
    );
    expect(packets.map(({ index }) => index)).toEqual(numbers(20));
  });

  it.each(Object.keys(KINDS) as Kind[])(
    "knows the first frame of any encoder (%s)",
    async (kind) => {
      const parts = [about("Xing", kind), ...frames(20, kind, 1)];
      const { packets } = await indexed(...parts);
      expect(packets.map(({ index }) => index)).toEqual(numbers(20, 1));
    },
  );

  it("goes by what most of it is", async () => {
    // No decoder could go on with an advertisement in mono before and in the
    // middle of an episode in stereo.
    const parts = [
      ...[about("Info", "mono"), ...frames(30, "mono", 500)],
      ...[about(), ...frames(45)],
      ...[...frames(30, "mono", 600), ...frames(30, "second", 700)],
      ...frames(45, "stereo", 45),
    ];
    const { packets, sides, rate } = await indexed(...parts);
    expect({ sides, rate }).toEqual({ sides: 2, rate: 44_100 });
    expect(packets.map(({ index }) => index)).toEqual(numbers(90));
    // Only the other half of what a frame says is different here.
    const { packets: later } = await indexed(
      ...frames(3, "stereo", 200),
      ...numbers(9).map((i) => {
        const mono = frame(i, "stereo");
        mono[3] = 0xc0;
        return mono;
      }),
    );
    expect(later.map(({ index }) => index)).toEqual(numbers(9));
  });

  it("misses nothing where one piece of the file ends", async () => {
    // It is read in pieces of 4 MiB, and this begins right before the second.
    const silence = new Uint8Array(4 * 1024 * 1024 - 200);
    const { packets } = await indexed(silence, ...frames(20));
    expect(packets.map(({ index }) => index)).toEqual(numbers(20));
  });

  it("needs no more than one frame", async () => {
    const { packets } = await indexed(frame(7));
    expect(packets.map(({ index }) => index)).toEqual([7]);
  });

  it("follows frames of any size", async () => {
    // Every third one has a byte more, as in most files.
    const parts = numbers(90).map((i) => frame(i, "stereo", i % 3 === 0));
    const { packets } = await indexed(...parts);
    expect(packets.map(({ index }) => index)).toEqual(numbers(90));
    expect(packets.slice(0, 4).map(({ size }) => size)).toEqual([
      ...[418, 417, 417, 418],
    ]);
  });

  it("goes on behind anything that does not belong there", async () => {
    // Like an episode with an advertisement in front of it.
    const parts = [
      ...[
        about(),
        ...frames(45),
        tag(1_000),
        about(),
        ...frames(45, "stereo", 45),
      ],
      // It only looks like a frame, and nothing follows it.
      new Uint8Array([0, ...KINDS.stereo.head, ...Array<number>(700).fill(7)]),
      ...frames(45, "stereo", 90),
    ];
    const { packets } = await indexed(...parts);
    expect(packets.map(({ index }) => index)).toEqual(numbers(135));
    packets.forEach(({ at }, index) =>
      expect(at).toBeCloseTo((index * 1_152) / 44_100, 4),
    );
  });

  it("finds the next frame where one is shorter than it says", async () => {
    const parts = frames(60);
    parts[30] = parts[30].slice(0, -1);
    const { packets } = await indexed(...parts);
    expect(packets.map(({ index }) => index)).toEqual(numbers(60));
  });

  it("does not believe a frame before one of another kind", async () => {
    // Both only look like some by chance, and in the middle of a real one.
    const first = frame(0);
    first.set(KINDS.second.head, KINDS.mono.size - 100);
    const chance = new Uint8Array(100);
    chance.set(KINDS.mono.head);
    const { packets } = await indexed(
      chance,
      first,
      ...frames(20, "stereo", 1),
    );
    expect(packets.map(({ index }) => index)).toEqual(numbers(21));
  });

  it("does not list a frame whose end is missing", async () => {
    const parts = frames(20);
    parts[19] = parts[19].slice(0, 300);
    const { packets } = await indexed(...parts);
    expect(packets.map(({ index }) => index)).toEqual(numbers(19));
    expect((await findMp3Frames(file(...parts)))!.sizes).toHaveLength(19);
  });

  it("is a file whose parts are as long as they say", async () => {
    const made = (await indexedMp3(file(tag(300), ...frames(50))))!;
    const bytes = new Uint8Array(await made.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const name = (at: number) =>
      String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const parts: string[] = [];
    let at = 0;
    while (at < bytes.length) {
      parts.push(name(at));
      const size = view.getUint32(at);
      at += size === 1 ? Number(view.getBigUint64(at + 8)) : size;
    }
    expect(parts).toEqual(["ftyp", "moov", "mdat"]);
    expect(at).toBe(bytes.length);
    // Some decoders want to know how much they get in a second.
    const about = numbers(bytes.length).find((at) => name(at) === "esds")!;
    const rates = [24, 28].map((behind) => view.getUint32(about + behind));
    expect(rates).toEqual(
      Array(2).fill(Math.round((417 * 8 * 44_100) / 1_152)),
    );
  });

  it("can be looked up a second at a time", async () => {
    // Nobody has to add up all sizes to know where something is.
    const { runs } = (await findMp3Frames(file(...frames(100))))!;
    expect(runs.map(({ count }) => count)).toEqual([40, 40, 20]);
    expect(runs.map(({ at }) => at)).toEqual([0, 40 * 417, 80 * 417]);
  });

  it("reads long files piece by piece, and copies nothing", async () => {
    const count = 25_000;
    const long = file(...frames(count));
    expect(long.size).toBeGreaterThan(10_000_000);
    const whole = vi.spyOn(long, "arrayBuffer");
    const slices = vi.spyOn(long, "slice");
    const made = (await indexedMp3(long))!;
    expect(whole).not.toHaveBeenCalled();
    // Pieces of 4 MB, the search for titles, and what the new file refers to.
    expect(slices.mock.calls.length).toBeLessThanOrEqual(6);
    // Four bytes for each of them, and very little besides.
    expect(made.size - long.size).toBeLessThan(count * 4.3);
    const { packets } = await read(made);
    expect(packets.map(({ index }) => index)).toEqual(
      numbers(count).map((index) => index % 65_536),
    );
  });

  it("is not made for something else", async () => {
    expect(await indexedMp3(file())).toBeUndefined();
    const noise = Uint8Array.from({ length: 50_000 }, (_, i) => (i * 7) % 251);
    expect(await indexedMp3(file(noise))).toBeUndefined();
    // One that only talks about others which are not there.
    expect(await indexedMp3(file(about()))).toBeUndefined();
  });
});
