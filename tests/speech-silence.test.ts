import { describe, expect, it, vi } from "vitest";
import {
  AutomaticSpeechRecognitionPipeline,
  Tensor,
  WhisperTokenizer,
} from "@huggingface/transformers";
import {
  SPEECH_SAMPLE_RATE,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
  type SpeechAudioChunk,
} from "../src/lib/speech-windowing";

// A public tokenizer with deterministic word pieces; no model files or inference.
const tokenizer = new WhisperTokenizer(
  {
    version: "1.0",
    truncation: null,
    padding: null,
    added_tokens: ["<|endoftext|>", "<|notimestamps|>"].map(
      (content, index) => ({
        id: 999 + index,
        content,
        single_word: false,
        lstrip: false,
        rstrip: false,
        normalized: false,
        special: true,
      }),
    ),
    normalizer: null,
    pre_tokenizer: null,
    post_processor: null,
    decoder: { type: "Fuse" },
    model: {
      type: "WordLevel",
      unk_token: "[UNK]",
      vocab: {
        "[UNK]": 0,
        " Say": 1,
        " it again.": 2,
        " Earlier.": 3,
        " After.": 4,
        "<|endoftext|>": 999,
        "<|notimestamps|>": 1000,
      },
    },
  },
  { eos_token: "<|endoftext|>", unk_token: "[UNK]" },
);
const timestamp = (seconds: number) =>
  tokenizer.timestamp_begin + Math.round(seconds / 0.02);
const segment = (start: number, words: number[], end: number) => [
  timestamp(start),
  ...words,
  timestamp(end),
];

function components(sequences: number[][]) {
  const releaseFeatures: ReturnType<typeof vi.spyOn>[] = [];
  const releaseTokens: ReturnType<typeof vi.spyOn>[] = [];
  let generated = 0;
  const processor = Object.assign(
    vi.fn<(audio: Float32Array) => Promise<{ input_features: Tensor }>>(
      async () => {
        const feature = new Tensor("float32", new Float32Array(1), [1]);
        releaseFeatures.push(vi.spyOn(feature, "dispose"));
        return { input_features: feature };
      },
    ),
    {
      feature_extractor: {
        config: { sampling_rate: 16000, chunk_length: 30, hop_length: 160 },
      },
    },
  );
  const model = {
    config: { model_type: "whisper", max_source_positions: 1500 },
    generate: vi.fn(async () => {
      const sequence = sequences[generated++];
      if (!sequence) throw new Error("Unexpected model generation");
      const output = new Tensor("int64", BigInt64Array.from(sequence, BigInt), [
        1,
        sequence.length,
      ]);
      releaseTokens.push(vi.spyOn(output, "dispose"));
      return output;
    }),
  };
  return { processor, model, tokenizer, releaseFeatures, releaseTokens };
}

type SignalInterval = readonly [start: number, end: number, value?: number];
function source(
  duration: number,
  intervals: readonly SignalInterval[] = [],
  negativeZero = false,
) {
  const closed = vi.fn();
  const read = vi.fn();
  const frames = Math.round(duration * SPEECH_SAMPLE_RATE);
  async function* chunks(): AsyncGenerator<SpeechAudioChunk> {
    try {
      for (
        let startFrame = 0;
        startFrame < frames;
        startFrame += SPEECH_SAMPLE_RATE
      ) {
        const samples = new Float32Array(
          Math.min(SPEECH_SAMPLE_RATE, frames - startFrame),
        );
        if (negativeZero) {
          samples.fill(-0);
          samples[0] = 0;
        }
        for (const [start, end, value = 0.25] of intervals) {
          const from = Math.max(
            0,
            Math.round(start * SPEECH_SAMPLE_RATE) - startFrame,
          );
          const until = Math.min(
            samples.length,
            Math.round(end * SPEECH_SAMPLE_RATE) - startFrame,
          );
          if (from < until) samples.fill(value, from, until);
        }
        read();
        yield { startFrame, samples };
      }
    } finally {
      closed();
    }
  }
  return { chunks: chunks(), closed, read, frames };
}

async function oracle(duration: number, sequences: number[][]) {
  const controlled = components(sequences);
  type Options = ConstructorParameters<
    typeof AutomaticSpeechRecognitionPipeline
  >[0];
  const pipeline = new AutomaticSpeechRecognitionPipeline({
    task: "automatic-speech-recognition",
    model: controlled.model as unknown as Options["model"],
    processor: controlled.processor as unknown as Options["processor"],
    tokenizer,
  });
  return pipeline(new Float32Array(duration * SPEECH_SAMPLE_RATE), {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: true,
    language: "english",
    task: "transcribe",
  });
}

describe("exact digital silence before the first signal", () => {
  it.each([1 / SPEECH_SAMPLE_RATE, 30, 31, 70])(
    "finishes %s seconds of positive/negative zero without extracting features or generating tokens",
    async (duration) => {
      const input = source(duration, [], true);
      const controlled = components([]);
      const progress = vi.fn();
      const output = await transcribeSpeechWindows(
        speechAudioWindows(input.chunks),
        controlled,
        { language: "english", onWindow: progress },
      );
      expect(output).toEqual({ text: "", chunks: [] });
      expect(controlled.processor).not.toHaveBeenCalled();
      expect(controlled.model.generate).not.toHaveBeenCalled();
      expect(progress.mock.calls.map(([count]) => count)).toEqual(
        Array.from(
          { length: speechWindowCount(input.frames) },
          (_, i) => i + 1,
        ),
      );
      expect(input.closed).toHaveBeenCalledOnce();
    },
  );

  it("treats even one subnormal nonzero sample as signal and permanently keeps later windows on the inference path", async () => {
    const input = source(70, [[0, 1 / SPEECH_SAMPLE_RATE, 2 ** -149]]);
    // No scripted words are needed: the first generated output being empty must
    // not allow skipping later zero windows once input contained a real value.
    const controlled = components([[], [], []]);
    const progress = vi.fn();
    await expect(
      transcribeSpeechWindows(speechAudioWindows(input.chunks), controlled, {
        language: "english",
        onWindow: progress,
      }),
    ).resolves.toEqual({ text: "", chunks: [] });
    expect(controlled.processor).toHaveBeenCalledTimes(3);
    expect(controlled.model.generate).toHaveBeenCalledTimes(3);
    expect(controlled.processor.mock.calls[0][0][0]).toBe(2 ** -149);
    expect(
      controlled.processor.mock.calls
        .slice(1)
        .every(([audio]) => audio.every((value) => value === 0)),
    ).toBe(true);
    expect(progress.mock.calls.map(([count]) => count)).toEqual([1, 2, 3]);
    for (const release of [
      ...controlled.releaseFeatures,
      ...controlled.releaseTokens,
    ]) {
      expect(release).toHaveBeenCalledOnce();
    }
    expect(input.closed).toHaveBeenCalledOnce();
  });

  it.each([
    [70, 55, 58],
    [51, 50.2, 50.8],
  ])(
    "preserves absolute timestamps after two skipped windows in a %s-second source",
    async (duration, start, end) => {
      const input = source(duration, [[start, end]]);
      const controlled = components([segment(start - 40, [4], end - 40)]);
      const progress = vi.fn();
      const output = await transcribeSpeechWindows(
        speechAudioWindows(input.chunks),
        controlled,
        { language: "english", onWindow: progress },
      );
      expect(output).toEqual({
        text: " After.",
        chunks: [{ text: " After.", timestamp: [start, end] }],
      });
      expect(controlled.processor).toHaveBeenCalledOnce();
      expect(controlled.processor.mock.calls[0][0]).toHaveLength(
        (duration - 40) * SPEECH_SAMPLE_RATE,
      );
      expect(controlled.model.generate).toHaveBeenCalledOnce();
      expect(progress.mock.calls.map(([count]) => count)).toEqual([1, 2, 3]);
      expect(input.closed).toHaveBeenCalledOnce();
    },
  );

  it("keeps an interior zero window on the normal merger path between repeated phrases", async () => {
    const sequences = [
      segment(0, [1, 2], 4),
      [...segment(0, [3], 10), ...segment(11, [4], 20)],
      segment(15, [1, 2], 18),
    ];
    const input = source(70, [
      [0, 4],
      [55, 58],
    ]);
    const controlled = components(sequences);
    const output = await transcribeSpeechWindows(
      speechAudioWindows(input.chunks),
      controlled,
      { language: "english" },
    );
    expect(controlled.processor).toHaveBeenCalledTimes(3);
    expect(
      controlled.processor.mock.calls[1][0].every((value) => value === 0),
    ).toBe(true);
    expect(controlled.model.generate).toHaveBeenCalledTimes(3);
    expect(output).toEqual(await oracle(70, sequences));
    // Supplying empty tokens in the middle instead collapses the two real
    // repetitions into one segment spanning the long pause. Oracle parity alone
    // would not make that per-window shortcut safe.
    const skippedMiddle = await oracle(70, [sequences[0], [], sequences[2]]);
    expect(skippedMiddle).toEqual({
      text: " Say it again.",
      chunks: [{ text: " Say it again.", timestamp: [0, 58] }],
    });
    expect(output).not.toEqual(skippedMiddle);
    expect(output.text.match(/Say it again/g)).toHaveLength(2);
    expect(input.closed).toHaveBeenCalledOnce();
  });

  it.each([
    ["abort", 1],
    ["abort", 3],
    ["callback error", 1],
  ] as const)(
    "closes the source on %s during silent-prefix progress window %i",
    async (kind, stopAt) => {
      const input = source(70);
      const controlled = components([]);
      const controller = new AbortController();
      const reason = new Error("stop while advancing silent prefix");
      const progress = vi.fn((completed: number) => {
        if (completed !== stopAt) return;
        if (kind === "abort") controller.abort(reason);
        else throw reason;
      });
      await expect(
        transcribeSpeechWindows(
          speechAudioWindows(input.chunks, { signal: controller.signal }),
          controlled,
          {
            language: "english",
            signal: controller.signal,
            onWindow: progress,
          },
        ),
      ).rejects.toBe(reason);
      expect(progress).toHaveBeenCalledTimes(stopAt);
      expect(input.closed).toHaveBeenCalledOnce();
      expect(controlled.processor).not.toHaveBeenCalled();
      expect(controlled.model.generate).not.toHaveBeenCalled();
      expect(input.read).toHaveBeenCalledTimes(stopAt === 1 ? 31 : 70);
    },
  );
});
