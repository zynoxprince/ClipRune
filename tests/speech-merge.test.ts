import { describe, expect, it } from "vitest";
import {
  AutomaticSpeechRecognitionPipeline,
  Tensor,
  WhisperTokenizer,
} from "@huggingface/transformers";
import {
  MAX_SPEECH_WINDOW_TOKENS,
  SpeechSegmentMerger,
} from "../src/lib/speech-merge";

// Public tokenizer instance with a tiny deterministic Unicode vocabulary.
// The public ASR pipeline is the oracle; no model download/private API calls.
const corpus =
  " ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?'" +
  "今日は音声認識をテストしています。この境界で言葉を失わないことが大切です。次の文章です。日本語の文字です。再见再见。" +
  "هذه تجربة للتوقيت. الكلمات عند الحدود مهمة جدا. النهاية. مرحبا بالعالم.";
const vocabulary: Record<string, number> = { "[UNK]": 0 };
for (const character of new Set(corpus))
  vocabulary[character] = Object.keys(vocabulary).length;
const specials = ["<|en|>", "<|endoftext|>", "<|notimestamps|>"];
for (const [index, special] of specials.entries())
  vocabulary[special] = 998 + index;
const tokenizer = new WhisperTokenizer(
  {
    version: "1.0",
    truncation: null,
    padding: null,
    added_tokens: specials.map((content, index) => ({
      id: 998 + index,
      content,
      single_word: false,
      lstrip: false,
      rstrip: false,
      normalized: false,
      special: true,
    })),
    normalizer: null,
    pre_tokenizer: null,
    post_processor: null,
    decoder: { type: "Fuse" },
    model: { type: "WordLevel", vocab: vocabulary, unk_token: "[UNK]" },
  },
  { eos_token: "<|endoftext|>", unk_token: "[UNK]" },
);
const timestamp = (time: number) =>
  tokenizer.timestamp_begin + Math.round(time / 0.02);
const textTokens = (text: string) =>
  Array.from(text, (character) => {
    const token = vocabulary[character];
    if (token === undefined)
      throw new Error(`Missing test character ${character}`);
    return token;
  });
const speech = (start: number, text: string, end: number | null) => [
  timestamp(start),
  ...textTokens(text),
  ...(end === null ? [] : [timestamp(end)]),
];
const complete = (...segments: number[][]) => [
  998,
  ...segments.flat(),
  tokenizer.eos_token_id,
];
type PipelineOptions = ConstructorParameters<
  typeof AutomaticSpeechRecognitionPipeline
>[0];

async function compare(
  sequences: number[][],
  duration = (sequences.length - 1) * 20 + 30,
) {
  let index = 0;
  const processor = Object.assign(
    async () => ({
      input_features: new Tensor("float32", new Float32Array(1), [1]),
    }),
    {
      feature_extractor: {
        config: { sampling_rate: 16000, chunk_length: 30, hop_length: 160 },
      },
    },
  );
  const model = {
    config: { model_type: "whisper", max_source_positions: 1500 },
    generate: async () => {
      const tokens = sequences[index++];
      return new Tensor("int64", BigInt64Array.from(tokens, BigInt), [
        1,
        tokens.length,
      ]);
    },
  };
  const reference = new AutomaticSpeechRecognitionPipeline({
    task: "automatic-speech-recognition",
    model: model as unknown as PipelineOptions["model"],
    processor: processor as unknown as PipelineOptions["processor"],
    tokenizer,
  });
  const expected = await reference(
    new Float32Array(Math.round(duration * 16000)),
    {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      language: "english",
      task: "transcribe",
    },
  );
  const merger = new SpeechSegmentMerger(tokenizer);
  const chunks = sequences.flatMap((tokens, i) =>
    merger.push(tokens, [
      Math.min(30, duration - i * 20),
      i === 0 ? 0 : 5,
      i === sequences.length - 1 ? 0 : 5,
    ]),
  );
  chunks.push(...merger.finish());
  const actual = { text: chunks.map((chunk) => chunk.text).join(""), chunks };
  expect(actual).toEqual(expected);
  return actual;
}

describe("incremental Whisper segment merge", () => {
  it("matches ordinary segments and a missing final timestamp", async () => {
    await compare([
      complete(speech(0, " Hello world.", 4), speech(5, " And goodbye.", null)),
    ]);
  });
  it("preserves repeated words across overlapping windows", async () => {
    const result = await compare([
      complete(
        speech(0, " This is the beginning.", 18),
        speech(18, " We need very very careful timing at the boundary", 30),
      ),
      complete(
        speech(0, " We need very very careful timing at the boundary", 10),
        speech(11, " before we finish.", 20),
      ),
    ]);
    expect(result.text.match(/very/g)).toHaveLength(2);
  });
  it("retains CJK text without whitespace-based word assumptions", async () => {
    const result = await compare([
      complete(
        speech(0, " 今日は音声認識をテストしています。", 18),
        speech(18, " この境界で言葉を失わないことが大切です。", 30),
      ),
      complete(
        speech(0, " この境界で言葉を失わないことが大切です。", 10),
        speech(11, " 次の文章です。", 25),
      ),
    ]);
    expect(result.text.match(/言葉/g)).toHaveLength(1);
    expect(result.text).toContain("次の文章です");
  });
  it("keeps the same sentence spoken twice", async () => {
    const result = await compare([
      complete(
        speech(0, " Say it again.", 8),
        speech(10, " Say it again.", 18),
        speech(20, " The next sentence continues", 30),
      ),
      complete(
        speech(0, " The next sentence continues", 10),
        speech(12, " here.", 18),
      ),
    ]);
    expect(result.text.match(/Say it again/g)).toHaveLength(2);
  });
  it("matches existing behavior when boundary hypotheses disagree", async () => {
    await compare([
      complete(
        speech(0, " One earlier sentence.", 19),
        speech(19, " Border words one two.", 30),
      ),
      complete(
        speech(0, " Different output near this border.", 11),
        speech(12, " Last sentence.", 26),
      ),
    ]);
  });
  it("retains Arabic and exact offsets for a short final window", async () => {
    await compare(
      [
        complete(
          speech(0, " هذه تجربة للتوقيت.", 18),
          speech(18, " الكلمات عند الحدود مهمة جدا.", 30),
        ),
        complete(
          speech(0, " الكلمات عند الحدود مهمة جدا.", 10),
          speech(12, " النهاية.", 15),
        ),
      ],
      35,
    );
  });
  it("caps unresolved tokens before expensive overlap processing", () => {
    const merger = new SpeechSegmentMerger(tokenizer, 10);
    expect(() =>
      merger.push(complete(textTokens(" one two three four five")), [30, 0, 5]),
    ).toThrow(/timestamp boundaries/);
  });
  it("rejects malformed or oversized model tokens", () => {
    for (const tokens of [[NaN], [-1], [1.5], [100000]])
      expect(() =>
        new SpeechSegmentMerger(tokenizer).push(tokens, [30, 0, 0]),
      ).toThrow(/invalid tokens/);
    expect(() =>
      new SpeechSegmentMerger(tokenizer).push(
        Array(MAX_SPEECH_WINDOW_TOKENS + 1).fill(1),
        [30, 0, 0],
      ),
    ).toThrow(/too many tokens/);
  });
  it("rejects invalid timing and reuse after finishing", () => {
    const merger = new SpeechSegmentMerger(tokenizer);
    expect(() => merger.push([], [5, 5, 0])).toThrow(/timing/);
    merger.finish();
    expect(() => merger.push([], [30, 0, 0])).toThrow(/finished/);
    expect(() => merger.finish()).toThrow(/finished/);
  });
  it("matches 100 deterministic randomized public-pipeline outputs", async () => {
    let seed = 123456789;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const phrases = [
      " Good morning.",
      " 再见再见。",
      " مرحبا بالعالم.",
      " very very very",
      " Boundary text with punctuation!",
      " 日本語の文字です。",
    ];
    for (let i = 0; i < 100; i++) {
      const windows: number[][] = [];
      const count = 1 + Math.floor(random() * 3);
      for (let w = 0; w < count; w++) {
        const segments: number[][] = [];
        let start = 0;
        while (start < 26) {
          const end = Math.min(30, start + 3 + Math.floor(random() * 10));
          segments.push(
            speech(start, phrases[Math.floor(random() * phrases.length)], end),
          );
          start = end + Math.floor(random() * 3);
        }
        windows.push(complete(...segments));
      }
      await compare(windows);
    }
  });
});
