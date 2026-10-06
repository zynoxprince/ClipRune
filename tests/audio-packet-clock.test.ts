import { expect, it } from "vitest";
import {
  PacketClock,
  packetFrames,
  packetShape,
  type AudioPacket,
  type AudioPacketConfig,
  type AudioPacketSample,
} from "../src/lib/audio-packet-clock";

function aac(frames = 1024): AudioPacketConfig {
  const bits = (2 << 11) | (3 << 7) | (1 << 3) | (frames === 960 ? 4 : 0);
  return {
    codec: "mp4a.40.2",
    sampleRate: 48000,
    numberOfChannels: 1,
    description: new Uint8Array([bits >> 8, bits & 255]),
  };
}
function opus(preSkip = 312): AudioPacketConfig {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode("OpusHead"));
  head[8] = 1;
  head[9] = 1;
  head[10] = preSkip & 255;
  head[11] = preSkip >> 8;
  return {
    codec: "opus",
    sampleRate: 48000,
    numberOfChannels: 1,
    description: head,
  };
}
function packet(
  timestamp: number,
  toc = 19 << 3,
  duration = 0.02,
  data?: Uint8Array,
): AudioPacket {
  return { timestamp, duration, data: data ?? new Uint8Array([toc, 0]) };
}
const sample = (numberOfFrames: number, timestamp = 0): AudioPacketSample => ({
  numberOfFrames,
  timestamp,
});

it("reads AAC 1024/960-frame geometry from explicit ASC", () => {
  expect(packetShape(aac())).toEqual({
    codec: "aac-lc",
    frames: 1024,
    preSkip: 0,
  });
  expect(packetShape(aac(960))).toEqual({
    codec: "aac-lc",
    frames: 960,
    preSkip: 0,
  });
  expect(() => packetShape({ ...aac(), sampleRate: 44100 })).toThrow();
  expect(() =>
    packetShape({ ...aac(), description: new Uint8Array([0]) }),
  ).toThrow();
});

it("reads Opus TOC frame durations and frame counts", () => {
  const shape = packetShape(opus());
  for (const [config, frames] of [
    [16, 120],
    [17, 240],
    [18, 480],
    [19, 960],
    [0, 480],
    [1, 960],
    [2, 1920],
    [3, 2880],
    [12, 480],
    [13, 960],
  ])
    expect(packetFrames(packet(0, config << 3), shape)).toBe(frames);
  expect(packetFrames(packet(0, (19 << 3) | 1), shape)).toBe(1920);
  expect(
    packetFrames(packet(0, 0, 0, new Uint8Array([(19 << 3) | 3, 6])), shape),
  ).toBe(5760);
  expect(() =>
    packetFrames(packet(0, 0, 0, new Uint8Array([(19 << 3) | 3, 7])), shape),
  ).toThrow();
  expect(() =>
    packetFrames(packet(0, 0, 0, new Uint8Array([(19 << 3) | 3])), shape),
  ).toThrow();
});

it("bounds compressed packet payloads", () => {
  const shape = packetShape(aac());
  expect(() =>
    packetFrames({ ...packet(0), data: new Uint8Array() }, shape),
  ).toThrow();
  expect(() =>
    packetFrames({ ...packet(0), data: new Uint8Array(65537) }, shape),
  ).toThrow();
  expect(
    packetFrames({ ...packet(0), data: new Uint8Array(65536) }, shape),
  ).toBe(1024);
});

it("preserves AAC negative priming and real gaps despite stretched packet duration", () => {
  const clock = new PacketClock(aac(), 48000);
  expect(
    clock.map(
      packet(-1024 / 48000, 0, 1024 / 48000),
      sample(1024, -1024 / 48000),
      false,
    ),
  ).toBe(-1024);
  expect(clock.map(packet(0, 0, 1 + 1024 / 48000), sample(1024), false)).toBe(
    0,
  );
  expect(clock.map(packet(1 + 1024 / 48000, 0, 0.01), sample(480), true)).toBe(
    49024,
  );
  expect(clock.gapFrames).toBe(48000);
  expect(clock.maxResidualFrames).toBe(0);
});

it("applies Opus pre-skip only to the first output and accepts zero packet duration", () => {
  const clock = new PacketClock(opus(), 1000);
  expect(clock.map(packet(0), sample(648), false)).toBe(0);
  expect(clock.map(packet(0.021), sample(960, 0.0135), false)).toBe(648);
  expect(clock.map(packet(0.041, 19 << 3, 0), sample(960, 0.0335), false)).toBe(
    1608,
  );
  expect(clock.map(packet(1.061, 19 << 3, 0), sample(720, 0.0535), true)).toBe(
    50568,
  );
  expect(clock.gapFrames).toBe(48000);
});

it("retains the timeline when Opus packet frame durations change", () => {
  const clock = new PacketClock(opus(), 1000);
  expect(clock.map(packet(0, 18 << 3), sample(168), false)).toBe(0);
  expect(clock.map(packet(0.011, 19 << 3), sample(960), false)).toBe(168);
  expect(clock.map(packet(0.031, 3 << 3), sample(2880), false)).toBe(1128);
  expect(clock.map(packet(0.091, 19 << 3), sample(960), true)).toBe(4008);
});

it("rejects repeatedly swallowed sub-tick gaps", () => {
  const clock = new PacketClock(opus(), 1000);
  clock.map(packet(0), sample(648), false);
  clock.map(packet(0.021), sample(960), false);
  expect(() => clock.map(packet(0.042), sample(960), false)).toThrow(
    "accumulated",
  );
});

it("does not accumulate normal quantized grid error", () => {
  const clock = new PacketClock(opus(), 1000);
  clock.map(packet(0), sample(648), false);
  for (let n = 1; n < 10000; n++)
    clock.map(
      packet(Math.round((n * 0.02 + 0.0005) * 1000) / 1000),
      sample(960),
      false,
    );
  expect(clock.maxResidualFrames).toBeLessThanOrEqual(48);
  expect(clock.count).toBe(10000);
});

it("rejects overlap and missing or extra decoded frames", () => {
  const clock = new PacketClock(aac(), 48000);
  clock.map(packet(0), sample(1024), false);
  expect(() => clock.map(packet(0.01), sample(1024), false)).toThrow(
    "Overlapping",
  );
  expect(() =>
    new PacketClock(opus(), 1000).map(packet(0), sample(960), false),
  ).toThrow("frame counts");
  expect(() =>
    new PacketClock(opus(1000), 1000).map(packet(0), sample(960), false),
  ).toThrow("frame counts");
});

it("rejects unknown coarse timestamp grids and non-finite origins or packet timing", () => {
  for (const resolution of [1, NaN, Infinity])
    expect(() => new PacketClock(opus(), resolution)).toThrow();
  expect(() =>
    new PacketClock(aac(), 48000).map(packet(0), sample(1024, NaN), false),
  ).toThrow();
  expect(() =>
    new PacketClock(aac(), 48000).map(packet(Infinity), sample(1024), false),
  ).toThrow();
  for (const duration of [-1, NaN, Infinity])
    expect(() =>
      new PacketClock(aac(), 48000).map(
        packet(0, 0, duration),
        sample(1024),
        false,
      ),
    ).toThrow();
});

it("honors configuration view offsets and supports explicit AAC sample rates", () => {
  const padded = new Uint8Array([255, 0x11, 0x88, 255]);
  for (const description of [
    padded.subarray(1, 3),
    new DataView(padded.buffer, 1, 2),
    padded.slice(1, 3).buffer,
  ])
    expect(packetShape({ ...aac(), description })).toEqual(packetShape(aac()));
  const fields = [
    [2, 5],
    [15, 4],
    [48000, 24],
    [1, 4],
    [0, 3],
  ];
  const bits = fields
    .map(([value, size]) => value.toString(2).padStart(size, "0"))
    .join("");
  const description = Uint8Array.from(bits.match(/.{8}/g)!, (byte) =>
    parseInt(byte, 2),
  );
  expect(packetShape({ ...aac(), description })).toEqual(packetShape(aac()));
});

it("rejects unsupported codecs, AAC extensions, and Opus channel mappings", () => {
  expect(() => packetShape({ ...aac(), codec: "mp4a.40.5" })).toThrow();
  expect(() => packetShape({ ...aac(), numberOfChannels: 2 })).toThrow();
  expect(() => packetShape({ ...aac(), description: undefined })).toThrow();
  for (const flags of [1, 2])
    expect(() =>
      packetShape({
        ...aac(),
        description: new Uint8Array([0x11, 0x88 | flags]),
      }),
    ).toThrow();
  expect(() => packetShape({ ...opus(), sampleRate: 44100 })).toThrow();
  const description = new Uint8Array(opus().description as Uint8Array);
  description[18] = 1;
  expect(() => packetShape({ ...opus(), description })).toThrow();
});

it("accepts a shortened final packet only and rejects unsafe frame positions", () => {
  expect(new PacketClock(aac(), 48000).map(packet(0), sample(480), true)).toBe(
    0,
  );
  for (const frames of [0, 480, 1025])
    expect(() =>
      new PacketClock(aac(), 48000).map(packet(0), sample(frames), false),
    ).toThrow();
  expect(() =>
    new PacketClock(aac(), 48000).map(
      packet(0),
      sample(1024, Number.MAX_SAFE_INTEGER),
      true,
    ),
  ).toThrow("drift");
});
