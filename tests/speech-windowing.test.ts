import { describe, expect, it, vi } from "vitest";
import type { Tensor } from "@huggingface/transformers";
import {
  MAX_GENERATED_SPEECH_CHARACTERS,
  MAX_GENERATED_SPEECH_SEGMENTS,
  SPEECH_SAMPLE_RATE,
  speechAudioChunks,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
  type SpeechComponents,
  type SpeechWindow,
} from "../src/lib/speech-windowing";

async function* samples(length: number, size = 10) {
  for (let at = 0; at < length; at += size)
    yield {
      startFrame: at,
      samples: Float32Array.from(
        { length: Math.min(size, length - at) },
        (_, i) => at + i,
      ),
    };
}
const modelSamples = new Float32Array(30 * SPEECH_SAMPLE_RATE);
// Generation/cleanup tests must exercise a window containing actual signal.
modelSamples[0] = 0.1;
function* modelWindows(count: number): Generator<SpeechWindow> {
  for (let i = 0; i < count; i++)
    yield {
      samples: modelSamples,
      stride: [30, 0, 0],
      startFrame: i * modelSamples.length,
      isLast: i === count - 1,
    };
}
function components({ tokens = [1000, 1, 1100], text = "hello" } = {}) {
  const releaseFeatures = vi.fn();
  const releaseTokens = vi.fn();
  const tokenOutput = {
    dims: [1, tokens.length],
    tolist: vi.fn(() => [tokens]),
    dispose: releaseTokens,
  };
  const feature = { dispose: releaseFeatures } as unknown as Tensor;
  const processor = Object.assign(
    vi.fn(async () => ({ input_features: feature })),
    {
      feature_extractor: {
        config: { sampling_rate: 16000, chunk_length: 30, hop_length: 160 },
      },
    },
  );
  const model = {
    config: { max_source_positions: 1500 },
    generate: vi.fn(async () => tokenOutput),
  };
  const tokenizer = {
    timestamp_begin: 1000,
    all_special_ids: [],
    decode: vi.fn(() => text),
  };
  return {
    processor,
    model,
    tokenizer,
    releaseFeatures,
    releaseTokens,
    tokenOutput,
  };
}

describe("bounded PCM windows", () => {
  it.each([0, 1, 5, 29, 30, 31, 49, 50, 51, 3000])(
    "preserves all original samples and overlap for %s seconds",
    async (length) => {
      const rate = 10;
      const result: SpeechWindow[] = [];
      for await (const window of speechAudioWindows(samples(length * rate), {
        sampleRate: rate,
      }))
        result.push(window);
      expect(result).toHaveLength(
        speechWindowCount(length * SPEECH_SAMPLE_RATE),
      );
      if (!length) return;
      for (let i = 0; i < result.length; i++) {
        expect(result[i].startFrame).toBe(i * 200);
        expect(result[i].samples.length).toBeLessThanOrEqual(300);
        expect(result[i].samples).toEqual(
          Float32Array.from(
            { length: Math.min(300, length * rate - i * 200) },
            (_, k) => i * 200 + k,
          ),
        );
        expect(result[i].stride).toEqual([
          result[i].samples.length / rate,
          i === 0 ? 0 : 5,
          i === result.length - 1 ? 0 : 5,
        ]);
        expect(result[i].isLast).toBe(i === result.length - 1);
      }
      const last = result.at(-1)!;
      expect(last.startFrame + last.samples.length).toBe(length * rate);
    },
  );
  it("uses one-second views without duplicating the full transferred PCM", () => {
    const audio = new Float32Array(SPEECH_SAMPLE_RATE * 2 + 1);
    const chunks = [...speechAudioChunks(audio)];
    expect(chunks.map((chunk) => chunk.startFrame)).toEqual([0, 16000, 32000]);
    expect(chunks.map((chunk) => chunk.samples.length)).toEqual([
      16000, 16000, 1,
    ]);
    expect(chunks.every((chunk) => chunk.samples.buffer === audio.buffer)).toBe(
      true,
    );
  });
  it("backpressures the source while a model window is held", async () => {
    let reads = 0;
    async function* source() {
      for await (const chunk of samples(600)) {
        reads++;
        yield chunk;
      }
    }
    const windows = speechAudioWindows(source(), { sampleRate: 10 });
    await windows.next();
    expect(reads).toBe(31);
    await Promise.resolve();
    expect(reads).toBe(31);
    await windows.return(undefined);
  });
  it("aborts and closes the decoder iterator before reading further", async () => {
    let closed = false;
    let reads = 0;
    async function* source() {
      try {
        for await (const chunk of samples(600)) {
          reads++;
          yield chunk;
        }
      } finally {
        closed = true;
      }
    }
    const abort = new AbortController();
    const windows = speechAudioWindows(source(), {
      sampleRate: 10,
      signal: abort.signal,
    });
    await windows.next();
    abort.abort();
    await expect(windows.next()).rejects.toThrow(/aborted/);
    expect(closed).toBe(true);
    expect(reads).toBe(31);
  });
  it.each([
    { startFrame: 100, samples: new Float32Array(10) },
    { startFrame: 0, samples: new Float32Array(21) },
  ])("rejects timeline gaps or oversized decoder chunks", async (chunk) => {
    const windows = speechAudioWindows([chunk], { sampleRate: 10 });
    await expect(windows.next()).rejects.toThrow(/contiguous/);
  });
});

describe("one-window Whisper generation", () => {
  it("disposes each feature before preparing the next and forwards language", async () => {
    const state = components();
    state.processor.mockImplementation(async () => {
      expect(state.releaseFeatures).toHaveBeenCalledTimes(
        state.processor.mock.calls.length - 1,
      );
      return {
        input_features: { dispose: state.releaseFeatures } as unknown as Tensor,
      };
    });
    const progress = vi.fn();
    const output = await transcribeSpeechWindows(modelWindows(3), state, {
      language: "japanese",
      onWindow: progress,
    });
    expect(output.text).toBe("hellohellohello");
    expect(output.chunks).toHaveLength(3);
    expect(state.releaseFeatures).toHaveBeenCalledTimes(3);
    expect(state.releaseTokens).toHaveBeenCalledTimes(3);
    expect(progress.mock.calls).toEqual([[1], [2], [3]]);
    expect(state.model.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        language: "japanese",
        task: "transcribe",
        return_timestamps: true,
        num_frames: 3000,
      }),
    );
  });
  it("releases features after a generation failure", async () => {
    const state = components();
    state.model.generate.mockRejectedValue(new Error("model failed"));
    await expect(
      transcribeSpeechWindows(modelWindows(2), state, { language: "english" }),
    ).rejects.toThrow("model failed");
    expect(state.releaseFeatures).toHaveBeenCalledTimes(1);
    expect(state.processor).toHaveBeenCalledTimes(1);
  });
  it("cleans both tensors if a progress callback fails", async () => {
    const state = components();
    await expect(
      transcribeSpeechWindows(modelWindows(2), state, {
        language: "english",
        onWindow() {
          throw new Error("callback failed");
        },
      }),
    ).rejects.toThrow("callback failed");
    expect(state.releaseFeatures).toHaveBeenCalledTimes(1);
    expect(state.releaseTokens).toHaveBeenCalledTimes(1);
    expect(state.processor).toHaveBeenCalledTimes(1);
  });
  it("stops after preparation if cancelled and releases its feature", async () => {
    const state = components();
    const abort = new AbortController();
    state.processor.mockImplementation(async () => {
      abort.abort();
      return {
        input_features: { dispose: state.releaseFeatures } as unknown as Tensor,
      };
    });
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, {
        language: "english",
        signal: abort.signal,
      }),
    ).rejects.toThrow(/aborted/);
    expect(state.model.generate).not.toHaveBeenCalled();
    expect(state.releaseFeatures).toHaveBeenCalledOnce();
  });
  it("discards generated tokens if cancellation happened during inference", async () => {
    const state = components();
    const abort = new AbortController();
    state.model.generate.mockImplementation(async () => {
      abort.abort();
      return state.tokenOutput;
    });
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, {
        language: "english",
        signal: abort.signal,
      }),
    ).rejects.toThrow(/aborted/);
    expect(state.tokenOutput.tolist).not.toHaveBeenCalled();
    expect(state.releaseFeatures).toHaveBeenCalledOnce();
    expect(state.releaseTokens).toHaveBeenCalledOnce();
  });
  it("rejects oversized token tensors before expanding them into arrays", async () => {
    const state = components();
    state.tokenOutput.dims = [1, 5000];
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, { language: "english" }),
    ).rejects.toThrow(/unexpected tokens/);
    expect(state.tokenOutput.tolist).not.toHaveBeenCalled();
    expect(state.releaseFeatures).toHaveBeenCalledOnce();
    expect(state.releaseTokens).toHaveBeenCalledOnce();
  });
  it("caps aggregate generated text and still releases the last tensors", async () => {
    const state = components({
      text: "a".repeat(MAX_GENERATED_SPEECH_CHARACTERS / 2),
    });
    await expect(
      transcribeSpeechWindows(modelWindows(3), state, { language: "english" }),
    ).rejects.toThrow(/too large/);
    expect(state.releaseFeatures).toHaveBeenCalledTimes(3);
    expect(state.releaseTokens).toHaveBeenCalledTimes(3);
  });
  it("caps generated segment count even when segment text is empty", async () => {
    const tokens = Array.from({ length: 1000 }, () => [1000, 1, 1100]).flat();
    const state = components({ tokens, text: "" });
    await expect(
      transcribeSpeechWindows(
        modelWindows(MAX_GENERATED_SPEECH_SEGMENTS / 1000 + 1),
        state,
        { language: "english" },
      ),
    ).rejects.toThrow(/too large/);
    expect(state.releaseFeatures).toHaveBeenCalledTimes(21);
  });
  it("checks final untimed text against the same output budget", async () => {
    const state = components({
      tokens: [1000, 1],
      text: "a".repeat(MAX_GENERATED_SPEECH_CHARACTERS + 1),
    });
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, { language: "english" }),
    ).rejects.toThrow(/too large/);
    expect(state.releaseFeatures).toHaveBeenCalledOnce();
  });
  it("rejects unsupported model geometry or blank language before processing", async () => {
    const state = components();
    state.model.config.max_source_positions = 1000;
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, { language: "english" }),
    ).rejects.toThrow(/configuration/);
    state.model.config.max_source_positions = 1500;
    await expect(
      transcribeSpeechWindows(modelWindows(1), state, { language: "" }),
    ).rejects.toThrow(/language/);
    expect(state.processor).not.toHaveBeenCalled();
  });
  it("reports an empty model transcript as empty without inventing text", async () => {
    const state: SpeechComponents = components({ tokens: [] });
    expect(
      await transcribeSpeechWindows(modelWindows(1), state, {
        language: "english",
      }),
    ).toEqual({ text: "", chunks: [] });
  });
});
