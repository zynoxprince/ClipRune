import type { AudioSample, InputAudioTrack } from "mediabunny";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openAudioReader, readDense } from "../src/lib/audio-reader";
import type { NativeAudioChunk } from "../src/lib/native-audio-source";

const RATE = 48_000;
const closed = vi.fn();
beforeEach(() => closed.mockClear());

/** What a file holds, and what the browser's decoder makes of it. */
const file = vi.hoisted(() => ({
  codec: "aac",
  packets: [] as { timestamp: number }[],
  /** Decoded sound from the given packet on. */
  decode: async function* () {} as (from: number) => AsyncIterable<unknown>,
}));
vi.mock("mediabunny", () => {
  const from = (time: number) =>
    Math.max(
      0,
      file.packets.findLastIndex(({ timestamp }) => timestamp <= time),
    );
  return {
    AudioSampleSink: class {
      samples(time = -Infinity) {
        return file.decode(from(time));
      }
    },
    EncodedPacketSink: class {
      async getKeyPacket(time: number) {
        return file.packets.findLast(({ timestamp }) => timestamp <= time);
      }
      async getFirstKeyPacket() {
        return file.packets[0];
      }
      async *packets(first = file.packets[0]) {
        yield* file.packets.slice(file.packets.indexOf(first));
      }
    },
  };
});
/** Decoded sound that counts its own frames, so a wrong one shows. */
function sample(
  timestamp: number,
  numberOfFrames: number,
  firstValue: number,
  { rate = RATE, channels = 1 } = {},
): AudioSample {
  const decoded = {
    timestamp,
    duration: numberOfFrames / rate,
    numberOfFrames,
    sampleRate: rate,
    numberOfChannels: channels,
    setTimestamp(next: number) {
      decoded.timestamp = next;
    },
    copyTo(
      plane: Float32Array,
      { frameOffset = 0, frameCount = 0, planeIndex = 0 },
    ) {
      for (let index = 0; index < frameCount; index++)
        plane[index] = firstValue + frameOffset + index + planeIndex * 1e6;
    },
    close: closed,
  };
  return decoded as unknown as AudioSample;
}
async function* stream(samples: AudioSample[]) {
  yield* samples;
}
async function read(
  samples: AudioSample[],
  range: { startTime: number; endTime: number },
  format = { sampleRate: RATE, numberOfChannels: 1 },
) {
  const chunks: NativeAudioChunk[] = [];
  await readDense(
    stream(samples),
    format,
    range,
    (chunk) => void chunks.push(chunk),
  );
  let next = Math.round(range.startTime * RATE);
  for (const chunk of chunks) {
    expect(chunk.startFrame).toBe(next);
    expect(chunk.numberOfFrames).toBeLessThanOrEqual(4096);
    next += chunk.numberOfFrames;
  }
  return chunks.flatMap((chunk) => Array.from(chunk.planes[0]));
}

describe("readDense", () => {
  it("does not tear the sound apart where a container rounds its timestamps", async () => {
    // Blocks of 1024 frames last 21.33 ms, but WebM stores whole milliseconds.
    const samples = Array.from({ length: 40 }, (_, index) =>
      sample(
        Math.round((index * 1024 * 1000) / RATE) / 1000,
        1024,
        index * 1024,
      ),
    );
    const values = await read(samples, { startTime: 0, endTime: 0.8 });
    expect(values).toHaveLength(38_400);
    expect(values.every((value, index) => value === index)).toBe(true);
    // The one after the end is closed, and those behind it are never decoded.
    expect(closed).toHaveBeenCalledTimes(39);
  });

  it("fills real gaps with silence and skips what overlaps", async () => {
    const values = await read(
      [
        sample(0, 4800, 1),
        sample(0.2, 4800, 9601),
        // Starts 20 ms too early: those frames were heard already.
        sample(0.28, 4800, 13_441),
      ],
      { startTime: 0, endTime: 0.5 },
    );
    expect(values[4799]).toBe(4800);
    expect(values.slice(4800, 9600).every((value) => value === 0)).toBe(true);
    expect(values[9600]).toBe(9601);
    expect(values[14_400]).toBe(14_401);
    expect(values.slice(18_240).every((value) => value === 0)).toBe(true);
    expect(values).toHaveLength(24_000);
  });

  it("starts and ends exactly where it was asked to", async () => {
    const samples = Array.from({ length: 10 }, (_, index) =>
      sample((index * 4800) / RATE, 4800, index * 4800),
    );
    const values = await read(samples, { startTime: 0.25, endTime: 0.6501 });
    expect(values[0]).toBe(12_000);
    expect(values).toHaveLength(Math.round(0.6501 * RATE) - 12_000);
    expect(values.at(-1)).toBe(Math.round(0.6501 * RATE) - 1);
  });

  it("stops when the format changes halfway", async () => {
    await expect(
      read([sample(0, 480, 0), sample(0.01, 480, 0, { rate: 44_100 })], {
        startTime: 0,
        endTime: 1,
      }),
    ).rejects.toThrow("changes its format");
  });
});

describe("openAudioReader", () => {
  const BLOCK = 960;
  /**
   * Packets of 20 ms at the given positions, in blocks. Like Chromium's, the
   * decoder counts on from the first packet, whatever the others say.
   */
  function record(
    positions: number[],
    { codec = "aac", silent = 0, perSample = 1 } = {},
  ) {
    file.codec = codec;
    file.packets = positions.map((position) => ({
      timestamp: (position * BLOCK) / RATE,
    }));
    file.decode = async function* (from) {
      const origin = Math.round(file.packets[from].timestamp * RATE);
      let frames = 0;
      for (
        let packet = from + silent;
        packet < positions.length;
        packet += perSample
      ) {
        const length = BLOCK * Math.min(perSample, positions.length - packet);
        // Every block says which packet it came from.
        yield sample((origin + frames) / RATE, length, packet * BLOCK);
        frames += length;
      }
    };
  }
  async function hear(
    startTime: number,
    endTime: number,
    skip: [number, number][] = [],
  ) {
    const reader = await openAudioReader({
      getCodec: async () => file.codec,
    } as unknown as InputAudioTrack);
    expect(reader!.metadata).toEqual({ sampleRate: RATE, numberOfChannels: 1 });
    const values: number[] = [];
    let heard = 0;
    await reader!.decode(
      ({ planes, startFrame, numberOfFrames }) => {
        values.length = Math.round(startFrame - startTime * RATE);
        values.push(...planes[0]);
        heard += numberOfFrames;
      },
      { startTime, endTime, skip },
    );
    expect(values).toHaveLength(Math.round((endTime - startTime) * RATE));
    const left = skip.reduce((sum, [from, to]) => sum + (to - from), 0);
    expect(heard).toBe(Math.round((endTime - startTime - left) * RATE));
    // The packet heard at every tenth of a block, or none.
    return (block: number) => {
      const value =
        values[Math.round(block * BLOCK - startTime * RATE + BLOCK / 10)];
      return value ? Math.floor(value / BLOCK) : undefined;
    };
  }
  const run = (from: number, count: number) =>
    Array.from({ length: count }, (_, index) => from + index);

  it("keeps the silence that decoders leave out", async () => {
    record([...run(0, 20), ...run(170, 80)]);
    const at = await hear(0, 5);
    expect([0, 10, 19].map(at)).toEqual([0, 10, 19]);
    expect([20, 100, 169].map(at)).toEqual([undefined, undefined, undefined]);
    expect([170, 200, 249].map(at)).toEqual([20, 50, 99]);
  });

  it("does the same when it starts in the middle", async () => {
    record([...run(0, 20), ...run(170, 80)]);
    const at = await hear(3, 4.5);
    expect([150, 169].map(at)).toEqual([undefined, undefined]);
    expect([170, 224].map(at)).toEqual([20, 74]);
  });

  it("jumps over what nobody will hear", async () => {
    record([...run(0, 500), ...run(600, 900)]);
    const decoded: number[] = [];
    const { decode } = file;
    file.decode = async function* (from) {
      for await (const block of decode(from)) {
        decoded.push(from);
        yield block;
      }
    };
    const at = await hear(2, 25, [
      [3, 11],
      [13, 24],
    ]);
    expect([100, 149].map(at)).toEqual([100, 149]);
    expect([550, 599, 600, 649].map(at)).toEqual([
      undefined,
      undefined,
      500,
      549,
    ]);
    expect([1200, 1249].map(at)).toEqual([1100, 1149]);
    // Eight blocks tell the format; the rest is what was asked for.
    expect(decoded.length).toBeLessThan(8 + 50 + 100 + 50 + 30);
  });

  it("does not drift with every seam of a joined recording", async () => {
    // Each part begins with a packet that lies over the end of the last part.
    const parts = Array.from({ length: 10 }, (_, part) =>
      run(part * 20 - 1, 21),
    ).flat();
    record(parts);
    const at = await hear(0, 4);
    for (let part = 0; part < 10; part++)
      expect(parts[at(part * 20 + 10)!]).toBe(part * 20 + 10);
  });

  it("knows that the first Vorbis packet makes no sound", async () => {
    record([0, ...run(0, 20), ...run(50, 20)], { codec: "vorbis", silent: 1 });
    const at = await hear(0, 1.4);
    expect([0, 19, 20, 49, 50, 69].map(at)).toEqual([
      1,
      20,
      undefined,
      undefined,
      21,
      40,
    ]);
  });

  it("trusts a decoder that collects several packets", async () => {
    record(run(0, 100), { perSample: 4 });
    const at = await hear(0, 2);
    expect([0, 50, 99].map(at)).toEqual([0, 50, 99]);
  });

  it("finds nothing in a track without sound", async () => {
    file.packets = [];
    file.decode = async function* () {};
    expect(
      await openAudioReader({
        getCodec: async () => "aac",
      } as unknown as InputAudioTrack),
    ).toBeUndefined();
  });
});
