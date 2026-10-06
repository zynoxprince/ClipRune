import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function decoded(duration = 1) {
  return { duration } as AudioBuffer;
}

function sourceFile(size = 16) {
  return {
    size,
    arrayBuffer: vi.fn(async () => new ArrayBuffer(16)),
  } as unknown as Blob & { arrayBuffer: ReturnType<typeof vi.fn> };
}

function audioEnvironment() {
  const samples = new Float32Array([0.1, -0.2, 0.3]);
  const decode = vi.fn<(bytes: ArrayBuffer) => Promise<AudioBuffer>>(async () =>
    decoded(),
  );
  const render = vi.fn(async () => ({
    getChannelData: (channel: number) => {
      expect(channel).toBe(0);
      return samples;
    },
  }));
  const close = vi.fn(async (): Promise<void> => {});
  const contexts: AudioContextOptions[] = [];
  const offlineContexts: number[][] = [];
  const sources: {
    buffer: AudioBuffer | null;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];
  vi.stubGlobal(
    "AudioContext",
    class {
      constructor(options: AudioContextOptions) {
        contexts.push(options);
      }
      decodeAudioData = decode;
      close = close;
    },
  );
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      destination = {};
      constructor(channels: number, length: number, rate: number) {
        offlineContexts.push([channels, length, rate]);
      }
      createBufferSource() {
        const source = {
          buffer: null as AudioBuffer | null,
          connect: vi.fn(),
          start: vi.fn(),
          disconnect: vi.fn(),
        };
        sources.push(source);
        return source;
      }
      startRendering = render;
    },
  );
  return { samples, decode, render, close, contexts, offlineContexts, sources };
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("bounded Web Audio preparation", () => {
  it("rejects oversized or overlong sources before reading bytes or creating a context", async () => {
    const env = audioEnvironment();
    const { prepareAudioSamples, MAX_AUDIO_PREPARATION_BYTES } =
      await import("../src/lib/audio-preparation");
    const tooLarge = sourceFile(MAX_AUDIO_PREPARATION_BYTES + 1);
    await expect(prepareAudioSamples(tooLarge)).rejects.toThrow("100 MiB");
    expect(tooLarge.arrayBuffer).not.toHaveBeenCalled();
    for (const duration of [1200.01, Infinity, NaN, 0, -1]) {
      const file = sourceFile();
      await expect(prepareAudioSamples(file, { duration })).rejects.toThrow();
      expect(file.arrayBuffer).not.toHaveBeenCalled();
    }
    expect(env.contexts).toHaveLength(0);
  });

  it("accepts the documented boundaries and returns 16 kHz mono audio with cleanup", async () => {
    const env = audioEnvironment();
    env.decode.mockResolvedValue(decoded(1200));
    const { prepareAudioSamples, MAX_AUDIO_PREPARATION_BYTES } =
      await import("../src/lib/audio-preparation");
    const stages: string[] = [];
    await expect(
      prepareAudioSamples(sourceFile(MAX_AUDIO_PREPARATION_BYTES), {
        duration: 1200,
        onStage: (stage) => stages.push(stage),
      }),
    ).resolves.toBe(env.samples);
    expect(env.contexts).toEqual([{ sampleRate: 16000 }]);
    expect(env.offlineContexts).toEqual([[1, 1200 * 16000, 16000]]);
    expect(env.sources[0].start).toHaveBeenCalledOnce();
    expect(env.sources[0].disconnect).toHaveBeenCalledOnce();
    expect(env.sources[0].buffer).toBeNull();
    expect(env.close).toHaveBeenCalledOnce();
    expect(stages).toEqual([
      "Reading source audio…",
      "Decoding source audio…",
      "Preparing mono audio…",
    ]);
  });

  it("rechecks decoded duration before allocating an offline audio buffer", async () => {
    const env = audioEnvironment();
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    for (const duration of [1200.01, Infinity, NaN, 0]) {
      env.decode.mockResolvedValueOnce(decoded(duration));
      await expect(
        prepareAudioSamples(sourceFile(), { duration: 10 }),
      ).rejects.toThrow();
    }
    expect(env.offlineContexts).toHaveLength(0);
    expect(env.close).toHaveBeenCalledTimes(4);
  });

  it("rejects cancellation promptly but queues a restart until slow decode and cleanup settle", async () => {
    const env = audioEnvironment();
    const decoding = deferred();
    const decodeGate = deferred<AudioBuffer>();
    const closing = deferred();
    const closeGate = deferred();
    env.decode.mockImplementationOnce(() => {
      decoding.resolve();
      return decodeGate.promise;
    });
    env.close.mockImplementationOnce(() => {
      closing.resolve();
      return closeGate.promise;
    });
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const controller = new AbortController();
    const first = prepareAudioSamples(sourceFile(), {
      signal: controller.signal,
    });
    await decoding.promise;
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });

    const restartFile = sourceFile();
    const restartStages: string[] = [];
    const restart = prepareAudioSamples(restartFile, {
      onStage: (stage) => restartStages.push(stage),
    });
    expect(restartStages).toEqual([
      "Waiting for earlier audio preparation to finish…",
    ]);
    expect(restartFile.arrayBuffer).not.toHaveBeenCalled();
    expect(env.decode).toHaveBeenCalledOnce();
    decodeGate.resolve(decoded());
    await closing.promise;
    expect(env.render).not.toHaveBeenCalled();
    expect(restartFile.arrayBuffer).not.toHaveBeenCalled();
    closeGate.resolve();
    await expect(restart).resolves.toBe(env.samples);
    expect(env.decode).toHaveBeenCalledTimes(2);
    expect(env.render).toHaveBeenCalledOnce();
    expect(env.close).toHaveBeenCalledTimes(2);
  });

  it("never reads or decodes an aborted queued job", async () => {
    const env = audioEnvironment();
    const decoding = deferred();
    const gate = deferred<AudioBuffer>();
    env.decode.mockImplementationOnce(() => {
      decoding.resolve();
      return gate.promise;
    });
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const first = prepareAudioSamples(sourceFile());
    await decoding.promise;
    const file = sourceFile();
    const controller = new AbortController();
    const queued = prepareAudioSamples(file, { signal: controller.signal });
    controller.abort();
    await expect(queued).rejects.toMatchObject({ name: "AbortError" });
    const third = prepareAudioSamples(sourceFile());
    gate.resolve(decoded());
    await first;
    await third;
    expect(file.arrayBuffer).not.toHaveBeenCalled();
    expect(env.decode).toHaveBeenCalledTimes(2);
    expect(env.close).toHaveBeenCalledTimes(2);
  });

  it("does not begin decode after cancellation during file reading", async () => {
    const env = audioEnvironment();
    const reading = deferred();
    const gate = deferred<ArrayBuffer>();
    const file = sourceFile();
    file.arrayBuffer.mockImplementation(() => {
      reading.resolve();
      return gate.promise;
    });
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const controller = new AbortController();
    const first = prepareAudioSamples(file, { signal: controller.signal });
    await reading.promise;
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const restartFile = sourceFile();
    const restart = prepareAudioSamples(restartFile);
    expect(restartFile.arrayBuffer).not.toHaveBeenCalled();
    gate.resolve(new ArrayBuffer(16));
    await restart;
    expect(env.decode).toHaveBeenCalledOnce();
    expect(env.close).toHaveBeenCalledOnce();
  });

  it("keeps an aborted offline render in the queue until it finishes", async () => {
    const env = audioEnvironment();
    const rendering = deferred();
    const gate = deferred<Awaited<ReturnType<typeof env.render>>>();
    env.render.mockImplementationOnce(() => {
      rendering.resolve();
      return gate.promise;
    });
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const controller = new AbortController();
    const first = prepareAudioSamples(sourceFile(), {
      signal: controller.signal,
    });
    await rendering.promise;
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const restartFile = sourceFile();
    const restart = prepareAudioSamples(restartFile);
    expect(restartFile.arrayBuffer).not.toHaveBeenCalled();
    expect(env.sources[0].disconnect).not.toHaveBeenCalled();
    gate.resolve({ getChannelData: () => env.samples });
    await restart;
    expect(env.sources[0].disconnect).toHaveBeenCalledOnce();
    expect(env.sources[0].buffer).toBeNull();
    expect(env.close).toHaveBeenCalledTimes(2);
  });

  it("unblocks the queue on ordinary decode and render failures, preserving their errors", async () => {
    const env = audioEnvironment();
    const decodeError = new Error("Decoder failed");
    const renderError = new Error("Render failed");
    env.decode.mockRejectedValueOnce(decodeError);
    env.render.mockRejectedValueOnce(renderError);
    env.close.mockRejectedValueOnce(new Error("Already closed"));
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const failedDecode = prepareAudioSamples(sourceFile());
    const failedRender = prepareAudioSamples(sourceFile());
    const success = prepareAudioSamples(sourceFile());
    await expect(failedDecode).rejects.toBe(decodeError);
    await expect(failedRender).rejects.toBe(renderError);
    await expect(success).resolves.toBe(env.samples);
    expect(env.close).toHaveBeenCalledTimes(3);
    expect(env.sources.every((source) => source.buffer === null)).toBe(true);
    expect(
      env.sources.every((source) => source.disconnect.mock.calls.length === 1),
    ).toBe(true);
  });

  it("honors an already aborted signal and aborts from a stage callback before native work", async () => {
    const env = audioEnvironment();
    const { prepareAudioSamples } =
      await import("../src/lib/audio-preparation");
    const controller = new AbortController();
    const reason = new DOMException("Cancelled by user", "AbortError");
    controller.abort(reason);
    const file = sourceFile();
    await expect(
      prepareAudioSamples(file, { signal: controller.signal }),
    ).rejects.toBe(reason);
    const nextController = new AbortController();
    await expect(
      prepareAudioSamples(file, {
        signal: nextController.signal,
        onStage: () => nextController.abort(reason),
      }),
    ).rejects.toBe(reason);
    expect(file.arrayBuffer).not.toHaveBeenCalled();
    expect(env.contexts).toHaveLength(0);
    // Drain the skipped native task before restoring the browser mocks.
    await prepareAudioSamples(sourceFile());
  });
});
