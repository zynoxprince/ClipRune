import assert from "node:assert/strict";
import { test } from "vitest";
import { createWindowedAudioPump } from "../src/lib/export-audio-pump";

import type {
  NativeAudioChunk,
  NativeAudioDecodeOptions,
} from "../src/lib/native-audio-source";
type FakeSample = {
  chunk: NativeAudioChunk;
  timestamp: number;
  close: () => void;
};
type HarnessOptions = {
  rate?: number;
  channels?: number;
  start?: number;
  end?: number;
  sizes?: number[];
  decodeError?: Error;
  mutate?: (chunk: NativeAudioChunk, index: number) => void;
};

function makeHarness({
  rate = 48000,
  channels = 2,
  start = 0.25,
  end = 1.25,
  sizes = [1024],
  decodeError,
  mutate,
}: HarnessOptions = {}) {
  const first = Math.round(start * rate),
    last = Math.round(end * rate);
  let produced = 0,
    callbacks = 0,
    maxCallbacks = 0,
    closed = 0;
  const recorded: FakeSample[] = [];
  const controller = new AbortController();
  const source = {
    metadata: { sampleRate: rate, numberOfChannels: channels },
    async decode(
      accept: (chunk: NativeAudioChunk) => Promise<void>,
      range: NativeAudioDecodeOptions,
    ) {
      assert.equal(range.startTime, start);
      assert.equal(range.endTime, end);
      assert.equal(typeof range.onProgress, "function");
      if (decodeError) throw decodeError;
      let current = first;
      while (current < last) {
        const length = Math.min(sizes[produced % sizes.length], last - current);
        const chunk = {
          startFrame: current,
          sampleRate: rate,
          numberOfChannels: channels,
          numberOfFrames: length,
          planes: Array.from({ length: channels }, (_, channel) =>
            Float32Array.from(
              { length },
              (_, i) => channel + (current + i) / rate,
            ),
          ),
        };
        mutate?.(chunk, produced);
        produced++;
        callbacks++;
        maxCallbacks = Math.max(callbacks, maxCallbacks);
        try {
          await accept(chunk);
        } finally {
          callbacks--;
        }
        current += length;
      }
    },
  };
  const pump = createWindowedAudioPump({
    source,
    startTime: start,
    endTime: end,
    signal: controller.signal,
    makeSample: (chunk, timestamp) => ({
      chunk,
      timestamp,
      close() {
        closed++;
      },
    }),
    addSample: async (sample) => {
      recorded.push(sample);
    },
  });
  return {
    pump,
    controller,
    recorded,
    get produced() {
      return produced;
    },
    get closed() {
      return closed;
    },
    get maxCallbacks() {
      return maxCallbacks;
    },
  };
}

test("advances in bounded windows with one retained producer callback", async () => {
  const harness = makeHarness();
  await harness.pump.advanceUntil(0.25);
  assert(harness.pump.stats.completedFrames >= 12000);
  assert(harness.pump.stats.completedFrames < 12000 + 1024);
  const chunks = harness.recorded.length;
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(harness.recorded.length, chunks);
  assert(harness.produced <= chunks + 1);
  await harness.pump.advanceUntil(0.5);
  await harness.pump.finish();
  assert.equal(harness.pump.stats.completedFrames, 48000);
  assert.equal(harness.maxCallbacks, 1);
  assert.equal(harness.closed, harness.recorded.length);
  assert.equal(harness.recorded[0].timestamp, 0);
});

test("sample contents and timestamps are invariant across packet boundaries", async () => {
  for (const rate of [44100, 48000, 96000]) {
    const outputs: Float32Array[] = [];
    for (const sizes of [[1024], [1, 17, 4096, 997]]) {
      const harness = makeHarness({
        rate,
        start: 0.12345,
        end: 0.76543,
        sizes,
      });
      await harness.pump.advanceUntil(0.3);
      await harness.pump.finish();
      const plane = new Float32Array(harness.pump.stats.totalFrames);
      let cursor = 0;
      for (const sample of harness.recorded) {
        assert.equal(sample.timestamp, cursor / rate);
        plane.set(sample.chunk.planes[0], cursor);
        cursor += sample.chunk.numberOfFrames;
      }
      outputs.push(plane);
    }
    assert.deepEqual(outputs[0], outputs[1]);
  }
});

test("rejects sparse, overlapping, malformed, or oversized source chunks", async () => {
  const mutations: NonNullable<HarnessOptions["mutate"]>[] = [
    (chunk) => {
      chunk.startFrame++;
    },
    (chunk, index) => {
      if (index) chunk.startFrame--;
    },
    (chunk) => {
      chunk.numberOfFrames = 4097;
    },
    (chunk) => {
      chunk.planes[0] = new Float32Array(1);
    },
    (chunk) => {
      chunk.sampleRate++;
    },
  ];
  for (const mutate of mutations) {
    const harness = makeHarness({ mutate });
    await assert.rejects(harness.pump.finish(), /dense bounded PCM contract/);
  }
});

test("propagates source failure and rejects subsequent advances", async () => {
  const harness = makeHarness({ decodeError: new Error("Decode failed") });
  await assert.rejects(harness.pump.advanceUntil(0.25), /Decode failed/);
  await assert.rejects(harness.pump.finish(), /Decode failed/);
});

test("consumer cancellation releases a producer waiting at the next window", async () => {
  const harness = makeHarness();
  await harness.pump.advanceUntil(0.25);
  harness.controller.abort();
  await assert.rejects(harness.pump.finish(), { name: "AbortError" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(harness.closed, harness.recorded.length);
});

test("encoder failure closes the owned sample", async () => {
  let closed = 0;
  const controller = new AbortController();
  const source = {
    metadata: { sampleRate: 48000, numberOfChannels: 1 },
    decode: async (accept: (chunk: NativeAudioChunk) => Promise<void>) =>
      accept({
        startFrame: 0,
        sampleRate: 48000,
        numberOfChannels: 1,
        numberOfFrames: 48,
        planes: [new Float32Array(48)],
      }),
  };
  const pump = createWindowedAudioPump({
    source,
    startTime: 0,
    endTime: 0.001,
    signal: controller.signal,
    makeSample: () => ({
      close() {
        closed++;
      },
    }),
    addSample: async () => {
      throw new Error("Encoder failed");
    },
  });
  await assert.rejects(pump.finish(), /Encoder failed/);
  assert.equal(closed, 1);
});
