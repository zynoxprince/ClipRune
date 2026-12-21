import type { AudioSample } from "mediabunny";
import { describe, expect, it, vi } from "vitest";
import { readDense } from "../src/lib/audio-reader";
import type { NativeAudioChunk } from "../src/lib/native-audio-source";

const RATE = 48_000;
const closed = vi.fn();
/** Decoded sound that counts its own frames, so a wrong one shows. */
function sample(
  timestamp: number,
  numberOfFrames: number,
  firstValue: number,
  { rate = RATE, channels = 1 } = {},
): AudioSample {
  return {
    timestamp,
    numberOfFrames,
    sampleRate: rate,
    numberOfChannels: channels,
    copyTo(
      plane: Float32Array,
      { frameOffset = 0, frameCount = 0, planeIndex = 0 },
    ) {
      for (let index = 0; index < frameCount; index++)
        plane[index] = firstValue + frameOffset + index + planeIndex * 1e6;
    },
    close: closed,
  } as unknown as AudioSample;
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
    expect(closed).toHaveBeenCalledTimes(40);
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
