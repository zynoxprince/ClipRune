import { describe, expect, it } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import { createWindowedAudioPump } from "../src/lib/export-audio-pump";
import type { NativeAudioChunk } from "../src/lib/native-audio-source";
import {
  spliceAudio,
  splicedDuration,
  splicedFrameTimes,
  type KeptParts,
} from "../src/lib/splice";

/** A source whose sound at every frame is given by a function. */
function source(
  sound: (frame: number) => number,
  { rate = 48_000, size = 1024, channels = 1 } = {},
): AudioReader {
  return {
    metadata: { sampleRate: rate, numberOfChannels: channels },
    async decode(consume, { startTime = 0, endTime = 60 } = {}) {
      const end = Math.round(endTime * rate);
      let at = Math.round(startTime * rate);
      while (at < end) {
        const count = Math.min(size, end - at);
        const first = at;
        await consume({
          startFrame: at,
          sampleRate: rate,
          numberOfChannels: channels,
          numberOfFrames: count,
          planes: Array.from({ length: channels }, () =>
            Float32Array.from({ length: count }, (_, index) =>
              sound(first + index),
            ),
          ),
        });
        at += count;
      }
    },
  };
}
async function heard(reader: AudioReader) {
  const chunks: NativeAudioChunk[] = [];
  await reader.decode((chunk) => void chunks.push(chunk));
  let next = 0;
  for (const chunk of chunks) {
    expect(chunk.startFrame).toBe(next);
    expect(chunk.planes[0]).toHaveLength(chunk.numberOfFrames);
    next += chunk.numberOfFrames;
  }
  return chunks.flatMap((chunk) => Array.from(chunk.planes[0]));
}

describe("splicedFrameTimes", () => {
  it("keeps an even pace and jumps over what was cut", () => {
    const times = splicedFrameTimes(
      [
        [1, 1.1],
        [2, 2.1],
      ],
      30,
    );
    expect(times).toHaveLength(6);
    [1, 1 + 1 / 30, 1 + 2 / 30, 2, 2 + 1 / 30, 2 + 2 / 30].forEach(
      (time, index) => expect(times[index]).toBeCloseTo(time, 9),
    );
  });
  it("never adds a frame for a rounding error", () => {
    // 3.1 + (8.1 - 4.4) is 6.799999999999999, which is 204 frames, not 205.
    const parts: KeptParts = [
      [0, 3.1],
      [4.4, 8.1],
      [8.9, 12],
    ];
    const times = splicedFrameTimes(parts, 30);
    expect(times).toHaveLength(Math.round(splicedDuration(parts) * 30));
    expect(times[204]).toBeCloseTo(8.9, 6);
    for (const time of times)
      expect(parts.some(([start, end]) => time >= start && time < end)).toBe(
        true,
      );
  });
  it("shows at least one frame of the shortest clip", () => {
    expect(splicedFrameTimes([[5, 5.01]], 30)).toEqual([5]);
  });
});

describe("spliceAudio", () => {
  it("joins the kept parts to the exact length, whatever the chunks", async () => {
    const parts: KeptParts = [
      [0.1, 0.4567],
      [0.6123, 0.9],
      [1.0001, 1.1],
      [1.5, 2.3333],
    ];
    const total = Math.round(splicedDuration(parts) * 44_100);
    const whole = await heard(
      spliceAudio(
        source((frame) => frame, { rate: 44_100, size: 4096 }),
        parts,
      ),
    );
    expect(whole).toHaveLength(total);
    for (const size of [1, 333, 1024])
      expect(
        await heard(
          spliceAudio(
            source((frame) => frame, { rate: 44_100, size }),
            parts,
          ),
        ),
      ).toEqual(whole);
    // Away from the joints the sound is untouched, and in its place.
    expect(whole[0]).toBe(4410);
    const second = Math.round((0.4567 - 0.1) * 44_100) + 1000;
    expect(Math.abs(whole[second] - (0.6123 * 44_100 + 1000))).toBeLessThan(2);
    expect(whole[total - 1]).toBe(Math.round(2.3333 * 44_100) - 1);
  });

  it("sounds the same when a reader jumps over what is far apart", async () => {
    const parts: KeptParts = [
      [1, 1.5],
      [2.5, 3],
      [40, 40.75],
      [55, 56],
    ];
    const whole = source((frame) => frame);
    const read: number[] = [];
    const jumping: AudioReader = {
      ...whole,
      decode: (consume, options = {}) =>
        whole.decode(async (chunk) => {
          const from = chunk.startFrame / 48_000;
          const to = from + chunk.numberOfFrames / 48_000;
          if (options.skip?.some(([start, end]) => from >= start && to <= end))
            return;
          read.push(from);
          await consume(chunk);
        }, options),
    };
    expect(await heard(spliceAudio(jumping, parts))).toEqual(
      await heard(spliceAudio(whole, parts)),
    );
    // Stopping for the second between the first two would take longer.
    expect(read.some((at) => at > 1.6 && at < 2.4)).toBe(true);
    expect(read.some((at) => at > 3.1 && at < 39.9)).toBe(false);
    expect(read.some((at) => at > 40.8 && at < 54.9)).toBe(false);
  });

  it("fades one side into the other, so a joint neither clicks nor drops out", async () => {
    // Two different steady levels stand for the two sides of a cut.
    const joined = await heard(
      spliceAudio(
        source((frame) => (frame < 48_000 ? 0.5 : -0.5)),
        [
          [0, 0.5],
          [1.5, 2],
        ],
      ),
    );
    const joint = 24_000;
    expect(joined.slice(0, joint - 240).every((v) => v === 0.5)).toBe(true);
    expect(joined.slice(joint + 240).every((v) => v === -0.5)).toBe(true);
    let largestStep = 0;
    for (let at = 1; at < joined.length; at++)
      largestStep = Math.max(
        largestStep,
        Math.abs(joined[at] - joined[at - 1]),
      );
    expect(largestStep).toBeLessThan(0.005);
  });

  it("keeps the loudness of noise across a joint", async () => {
    let seed = 1;
    const noise = Array.from({ length: 96_000 }, () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return seed / 1_073_741_823.5 - 1;
    });
    const parts: [number, number][] = [];
    for (let at = 0; at < 19; at++) parts.push([at / 10, at / 10 + 0.05]);
    const joined = await heard(
      spliceAudio(
        source((frame) => noise[frame]),
        parts,
      ),
    );
    const level = (values: number[]) =>
      Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
    const atJoints = parts
      .slice(1)
      .flatMap((_, index) =>
        joined.slice((index + 1) * 2400 - 240, (index + 1) * 2400 + 240),
      );
    expect(level(atJoints) / level(noise)).toBeGreaterThan(0.95);
    expect(level(atJoints) / level(noise)).toBeLessThan(1.05);
  });

  it("copes with parts and gaps shorter than a fade", async () => {
    const parts: KeptParts = [
      [0, 0.004],
      [0.006, 0.0065],
      [0.0066, 0.2],
    ];
    const joined = await heard(
      spliceAudio(
        source(() => 1),
        parts,
      ),
    );
    expect(joined).toHaveLength(Math.round(splicedDuration(parts) * 48_000));
    expect(joined.every((v) => v > 0.9 && v < 1.5)).toBe(true);
  });

  it("feeds the pump that keeps sound and picture together", async () => {
    const parts: KeptParts = [
      [0.25, 1],
      [2, 2.5001],
    ];
    const starts: number[] = [];
    const pump = createWindowedAudioPump({
      source: spliceAudio(
        source((frame) => frame, { channels: 6 }),
        parts,
      ),
      startTime: 0,
      endTime: splicedDuration(parts),
      signal: new AbortController().signal,
      makeSample: (chunk, timestamp) => {
        starts.push(timestamp);
        return { chunk, close: () => {} };
      },
      addSample: async () => {},
    });
    await pump.advanceUntil(0.5);
    expect(pump.stats.completedFrames).toBeGreaterThanOrEqual(24_000);
    expect(pump.stats.completedFrames).toBeLessThan(24_000 + 4096);
    await pump.finish();
    expect(pump.stats.finished).toBe(true);
    expect(starts[0]).toBe(0);
  });
});
