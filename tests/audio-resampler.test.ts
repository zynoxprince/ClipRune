import { describe, expect, it, vi } from "vitest";
import {
  MAX_RESAMPLER_INPUT_FRAMES,
  Mono16kResampler,
  OUTPUT_RATE,
  SUPPORTED_RESAMPLER_RATES,
} from "../src/lib/audio-resampler";

const rates = [...SUPPORTED_RESAMPLER_RATES];
type Segment = { samples: Float32Array; startFrame: number };

function packets(samples: Float32Array, sizes = [4096], origin = 0): Segment[] {
  const result: Segment[] = [];
  for (let offset = 0, packet = 0; offset < samples.length; packet++) {
    const end = Math.min(samples.length, offset + sizes[packet % sizes.length]);
    result.push({
      samples: samples.subarray(offset, end),
      startFrame: origin + offset,
    });
    offset = end;
  }
  return result;
}

async function collect(
  rate: number,
  segments: Segment[],
  duration: number,
  chunkFrames = 317,
  Resampler = Mono16kResampler,
) {
  const chunks: Float32Array[] = [];
  let length = 0;
  const resampler = new Resampler(rate, {
    chunkFrames,
    onChunk: ({ samples, sampleRate, startFrame }) => {
      expect(sampleRate).toBe(16000);
      expect(startFrame).toBe(length);
      expect(samples.length).toBeGreaterThan(0);
      expect(samples.length).toBeLessThanOrEqual(chunkFrames);
      length += samples.length;
      chunks.push(samples);
    },
  });
  for (const segment of segments)
    await resampler.add(segment.samples, segment.startFrame);
  const stats = await resampler.finish(duration);
  const output = new Float32Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  expect(length).toBe(Math.round(duration * OUTPUT_RATE));
  return { output, stats, chunks };
}

function signal(length: number) {
  return Float32Array.from(
    { length },
    (_, i) => Math.sin(i * 1.713) * 0.3 + Math.cos(i * 0.073) * 0.2,
  );
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("bounded mono 16 kHz resampling", () => {
  it.each(rates)(
    "is independent of input packets and output chunks at %i Hz",
    async (rate) => {
      const input = signal(rate / 25);
      const reference = await collect(
        rate,
        packets(input),
        input.length / rate,
        16000,
      );
      for (const [sizes, chunkFrames] of [
        [[997], 127],
        [[1, 3, 17, 511, 4096], 1],
      ] as const) {
        const actual = await collect(
          rate,
          packets(input, [...sizes]),
          input.length / rate,
          chunkFrames,
        );
        expect(actual.output).toEqual(reference.output);
      }
    },
  );

  it("preserves identity PCM exactly and gives each consumer its own output buffer", async () => {
    const input = new Float32Array([0.25, -0.125, 1, -1, 2, -2, 1e-30, -1e-30]);
    const result = await collect(
      16000,
      packets(input, [3]),
      input.length / 16000,
      3,
    );
    expect(result.output).toEqual(input);
    expect(result.chunks.map((chunk) => chunk.length)).toEqual([3, 3, 2]);
    expect(new Set(result.chunks.map((chunk) => chunk.buffer)).size).toBe(3);
  });

  it.each([
    [8000, 1000, 1000, true],
    [8000, 1000, 7000, false],
    [8000, 3300, 3300, true],
    [22050, 7000, 7000, true],
    [32000, 7000, 7000, true],
    [32000, 9000, 7000, false],
    [44100, 7000, 7000, true],
    [44100, 9000, 7000, false],
    [48000, 7000, 7000, true],
    [48000, 9000, 7000, false],
    [96000, 12000, 4000, false],
  ])(
    "preserves passband or rejects aliases: %i Hz input, %i Hz tone, %i Hz measurement",
    async (rate, frequency, measured, passband) => {
      const input = Float32Array.from(
        { length: Math.ceil(rate / 8) },
        (_, i) => 0.5 * Math.sin((2 * Math.PI * frequency * i) / rate),
      );
      const { output } = await collect(rate, packets(input), 0.125);
      // This interior 80 ms contains whole periods at every measured frequency.
      let sine = 0,
        cosine = 0;
      for (let i = 360; i < 1640; i++) {
        const phase = (2 * Math.PI * measured * i) / OUTPUT_RATE;
        sine += output[i] * Math.sin(phase);
        cosine += output[i] * Math.cos(phase);
      }
      const amplitude = (2 * Math.hypot(sine, cosine)) / 1280;
      if (passband) expect(Math.abs(amplitude - 0.5)).toBeLessThan(0.001);
      else expect(amplitude).toBeLessThan(0.00005);
    },
  );

  it.each(rates)(
    "keeps an interior impulse on the source timeline at %i Hz",
    async (rate) => {
      const input = new Float32Array(rate / 25);
      const sourceFrame = Math.floor(rate * 0.021) + 1;
      input[sourceFrame] = 1;
      const { output } = await collect(
        rate,
        packets(input, [113]),
        input.length / rate,
      );
      let peak = 0;
      for (let i = 1; i < output.length; i++)
        if (Math.abs(output[i]) > Math.abs(output[peak])) peak = i;
      expect(
        Math.abs(peak - (sourceFrame * OUTPUT_RATE) / rate),
      ).toBeLessThanOrEqual(0.500001);
    },
  );

  it.each(rates)(
    "preserves gaps, negative priming, and one repeated timestamp frame at %i Hz",
    async (rate) => {
      const length = rate / 25;
      const data = signal(length);
      const dense = new Float32Array(length);
      const segments = [
        [31, 131],
        [197, 297],
      ].map(([start, end]) => {
        dense.set(data.subarray(start, end), start);
        return { samples: data.subarray(start, end), startFrame: start };
      });
      expect((await collect(rate, segments, length / rate)).output).toEqual(
        (await collect(rate, packets(dense), length / rate)).output,
      );
      const cut = Math.floor(length / 2);
      const overlap = [
        { samples: data.subarray(0, cut), startFrame: 0 },
        { samples: data.subarray(cut - 1), startFrame: cut - 1 },
      ];
      expect((await collect(rate, overlap, length / rate)).output).toEqual(
        (await collect(rate, packets(data), length / rate)).output,
      );
      const prefix = rate / 25;
      const primed = signal(prefix + length);
      const reference = await collect(
        rate,
        packets(primed),
        primed.length / rate,
      );
      const negative = await collect(
        rate,
        packets(primed, [127], -prefix),
        length / rate,
      );
      expect(negative.output).toEqual(reference.output.subarray(640));
    },
  );

  it("rounds duration exactly and pads missing trailing audio with zeros", async () => {
    for (const [duration, expected] of [
      [3.49 / 16000, [1, 0, 0]],
      [3.5 / 16000, [1, 0, 0, 0]],
    ] as const) {
      const { output } = await collect(
        16000,
        [{ samples: new Float32Array([1]), startFrame: 0 }],
        duration,
      );
      expect([...output]).toEqual(expected);
    }
    expect((await collect(16000, [], 0.5 / 16000)).output).toEqual(
      new Float32Array(1),
    );
  });

  it.each(rates)(
    "keeps its buffer, phase tables, and copied chunks bounded at %i Hz",
    async (rate) => {
      const input = signal(Math.floor(rate / 8));
      const { stats } = await collect(
        rate,
        packets(input),
        input.length / rate,
        23,
      );
      expect(stats.inputFrames).toBe(input.length);
      expect(stats.outputFrames).toBe(
        Math.round((input.length * OUTPUT_RATE) / rate),
      );
      expect(stats.inputFramesCopiedAtOnce).toBe(
        Math.min(input.length, MAX_RESAMPLER_INPUT_FRAMES),
      );
      expect(stats.maxOutputChunk).toBe(23);
      // A chunk, and what a filter still needs of the ones before.
      expect(stats.bufferBytes).toBeGreaterThan(16384);
      expect(stats.bufferBytes).toBeLessThan(rate > 96_000 ? 24576 : 20480);
      expect(stats.phaseTableBytes).toBeLessThanOrEqual(1024 * 1024);
      expect(stats).not.toHaveProperty("silenceFrames");
    },
  );
});

it("does the same in browsers without quick programs", async () => {
  // There is a long silence in between, which comes at once.
  const hear = (rate: number, Resampler?: typeof Mono16kResampler) => {
    const input = signal(rate / 5);
    const later = packets(input, undefined, rate);
    return collect(rate, [...packets(input), ...later], 1.2, 1000, Resampler);
  };
  const quick = [await hear(44100), await hear(48000)];
  const missing = vi
    .spyOn(WebAssembly, "Module")
    .mockImplementation(function () {
      throw new WebAssembly.CompileError("Invalid opcode 0xfd");
    });
  vi.resetModules();
  const slow = await import("../src/lib/audio-resampler");
  for (const [index, rate] of [44100, 48000].entries()) {
    const { output } = await hear(rate, slow.Mono16kResampler);
    expect(output).toHaveLength(19_200);
    const differences = output.map((value, at) =>
      Math.abs(value - quick[index].output[at]),
    );
    const most = Math.max(...differences);
    // They add up in another order, so they cannot be quite the same.
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(1e-6);
  }
  expect(missing).toHaveBeenCalledOnce();
  missing.mockRestore();
});

describe("resampler validation and lifecycle", () => {
  it("rejects unreviewed rates, invalid output chunk sizes, and missing consumers", () => {
    expect(OUTPUT_RATE).toBe(16000);
    expect(MAX_RESAMPLER_INPUT_FRAMES).toBe(4096);
    for (const rate of [0, -8000, 11000, 44056, 44100.5, NaN, Infinity])
      expect(() => new Mono16kResampler(rate, { onChunk: () => {} })).toThrow();
    for (const chunkFrames of [0, -1, 1.5, 16001, NaN, Infinity])
      expect(
        () => new Mono16kResampler(16000, { chunkFrames, onChunk: () => {} }),
      ).toThrow();
    expect(
      () => new Mono16kResampler(16000, { onChunk: null as never }),
    ).toThrow();
  });

  it("rejects invalid input without emitting and makes that failure terminal", async () => {
    const limit = 86400 * 16000;
    const invalid: [unknown, number][] = [
      [[], 0],
      [new Float64Array(1), 0],
      [null, 0],
      [new Float32Array(), 0],
      [new Float32Array(4097), 0],
      ...[NaN, Infinity, -Infinity].map((value): [Float32Array, number] => [
        new Float32Array([1, value]),
        0,
      ]),
      ...[
        0.5,
        NaN,
        Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        -limit - 1,
        limit,
      ].map((start): [Float32Array, number] => [new Float32Array([1]), start]),
      [new Float32Array(2), limit - 1],
    ];
    for (const [samples, start] of invalid) {
      const onChunk = vi.fn();
      const resampler = new Mono16kResampler(16000, {
        onChunk,
        chunkFrames: 1,
      });
      const failure = await resampler
        .add(samples as Float32Array, start)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      await expect(resampler.add(new Float32Array([1]), 0)).rejects.toBe(
        failure,
      );
      await expect(resampler.finish(1)).rejects.toBe(failure);
      expect(onChunk).not.toHaveBeenCalled();
    }
  });

  it("rejects overlaps larger than one frame", async () => {
    const resampler = new Mono16kResampler(16000, { onChunk: () => {} });
    await resampler.add(new Float32Array([1, 2, 3]), 0);
    await expect(resampler.add(new Float32Array([4, 5]), 1)).rejects.toThrow();
    await expect(resampler.finish(1)).rejects.toThrow();
  });

  it("validates duration before padding and rejects an output already beyond the end", async () => {
    for (const duration of [0, -1, NaN, Infinity, 86400.001, 0.49 / 16000]) {
      const onChunk = vi.fn();
      const resampler = new Mono16kResampler(16000, { onChunk });
      await expect(resampler.finish(duration)).rejects.toThrow();
      await expect(resampler.add(new Float32Array([1]), 0)).rejects.toThrow();
      expect(onChunk).not.toHaveBeenCalled();
    }
    const resampler = new Mono16kResampler(16000, {
      chunkFrames: 1,
      onChunk: () => {},
    });
    await resampler.add(new Float32Array([1, 2]), 0);
    await expect(resampler.finish(1 / 16000)).rejects.toThrow();

    const onChunk = vi.fn();
    const buffered = new Mono16kResampler(48000, { onChunk });
    await buffered.add(new Float32Array(4), 0);
    await expect(buffered.finish(1 / 16000)).rejects.toThrow();
    expect(onChunk).not.toHaveBeenCalled();
  });

  it("accepts inclusive timeline bounds without processing an entire day", async () => {
    const stop = new Error("Consumer stopped the boundary probe");
    for (const operation of ["add", "finish"]) {
      const onChunk = vi.fn(() => {
        throw stop;
      });
      const resampler = new Mono16kResampler(16000, {
        chunkFrames: 1,
        onChunk,
      });
      await expect(
        operation === "add"
          ? resampler.add(new Float32Array([1]), 86400 * 16000 - 1)
          : resampler.finish(86400),
      ).rejects.toBe(stop);
      expect(onChunk).toHaveBeenCalledTimes(1);
    }
    const negative = await collect(
      16000,
      [{ samples: new Float32Array([1]), startFrame: -86400 * 16000 }],
      1 / 16000,
    );
    expect(negative.output).toEqual(new Float32Array(1));
  });

  it("uses 16000-frame default output chunks and returns defensive stats", async () => {
    const lengths: number[] = [];
    const resampler = new Mono16kResampler(16000, {
      onChunk: ({ samples }) => {
        lengths.push(samples.length);
      },
    });
    const input = new Float32Array(16001);
    for (const segment of packets(input))
      await resampler.add(segment.samples, segment.startFrame);
    Object.assign(resampler.stats, { outputFrames: 999 });
    const stats = await resampler.finish(input.length / 16000);
    expect(lengths).toEqual([16000, 1]);
    expect(stats.outputFrames).toBe(16001);
    await expect(resampler.finish(input.length / 16000)).rejects.toThrow();
    await expect(resampler.add(new Float32Array([1]), 16001)).rejects.toThrow();
  });

  it("waits for consumer acknowledgement before emitting another chunk", async () => {
    const entered = deferred(),
      gate = deferred();
    const onChunk = vi.fn(async () => {
      entered.resolve();
      await gate.promise;
    });
    const resampler = new Mono16kResampler(16000, { chunkFrames: 4, onChunk });
    let completed = false;
    const pending = resampler.add(new Float32Array(12), 0).then(() => {
      completed = true;
    });
    await entered.promise;
    expect(completed).toBe(false);
    expect(onChunk).toHaveBeenCalledTimes(1);
    gate.resolve();
    await pending;
    expect(onChunk).toHaveBeenCalledTimes(3);
    await resampler.finish(12 / 16000);
  });

  it.each([false, true])(
    "preserves callback failure identity (async=%s)",
    async (asynchronous) => {
      const failure = new Error("Consumer failed");
      const resampler = new Mono16kResampler(16000, {
        chunkFrames: 1,
        onChunk: () => {
          if (asynchronous) return Promise.reject(failure);
          throw failure;
        },
      });
      await expect(resampler.add(new Float32Array([1]), 0)).rejects.toBe(
        failure,
      );
      await expect(resampler.finish(1)).rejects.toBe(failure);
    },
  );

  it.each(["resolve", "reject"] as const)(
    "aborts a blocked callback and ignores its late %s",
    async (late) => {
      const controller = new AbortController();
      const entered = deferred(),
        gate = deferred();
      const onChunk = vi.fn(() => {
        entered.resolve();
        return gate.promise;
      });
      const resampler = new Mono16kResampler(16000, {
        signal: controller.signal,
        chunkFrames: 4,
        onChunk,
      });
      const outcome = resampler
        .add(new Float32Array(12), 0)
        .catch((error: unknown) => error);
      await entered.promise;
      const reason = new DOMException("Stopped by caller", "AbortError");
      controller.abort(reason);
      expect(await outcome).toBe(reason);
      if (late === "resolve") gate.resolve();
      else gate.reject(new Error("Late consumer failure"));
      await Promise.resolve();
      await expect(resampler.finish(1)).rejects.toBe(reason);
      expect(onChunk).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["add", "add"],
    ["add", "finish"],
    ["finish", "add"],
    ["finish", "finish"],
  ] as const)(
    "terminates both operations when %s overlaps %s",
    async (active, concurrent) => {
      const entered = deferred(),
        gate = deferred();
      const onChunk = vi.fn(() => {
        entered.resolve();
        return gate.promise;
      });
      const resampler = new Mono16kResampler(16000, {
        chunkFrames: 4,
        onChunk,
      });
      const pending = (
        active === "add"
          ? resampler.add(new Float32Array(8), 0)
          : resampler.finish(8 / 16000)
      ).catch((error: unknown) => error);
      await entered.promise;
      const failure = await (
        concurrent === "add"
          ? resampler.add(new Float32Array(1), 8)
          : resampler.finish(8 / 16000)
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(Error);
      expect(await pending).toBe(failure);
      gate.resolve();
      await expect(resampler.finish(1)).rejects.toBe(failure);
      expect(onChunk).toHaveBeenCalledTimes(1);
    },
  );
});
