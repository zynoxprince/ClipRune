import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelFiles } from "@/lib/model-files";
import { getSpeechModel } from "@/lib/speech-models";
import { openRecognizer } from "@/lib/speech-recognizer";
import { wordsFromSpikes } from "@/lib/spike-transcribe";
import { repeatedTokens } from "@/lib/cohere-transcribe";

type Feeds = Record<
  string,
  { data: ArrayLike<number | bigint>; dims: number[] }
>;
const engine = vi.hoisted(() => ({
  /** What opened models answer, in the order in which they are opened. */
  runs: [] as ((feeds: never, wanted?: string[]) => object)[],
  create: vi.fn(),
  env: { versions: { web: "1.2.3" }, wasm: {} as Record<string, unknown> },
}));
vi.mock("onnxruntime-web/wasm", () => {
  class Tensor {
    constructor(
      readonly type: string,
      readonly data: ArrayLike<number | bigint>,
      readonly dims: number[],
    ) {}
  }
  engine.create.mockImplementation(async () => ({
    run: engine.runs.shift(),
  }));
  return {
    env: engine.env,
    Tensor,
    InferenceSession: { create: engine.create },
  };
});

const RATE = 16000;
const voice = (seconds: number, level = 0.3) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, i) => level * Math.sin(i * 0.15),
  );
/** The smallest ONNX model, as far as anybody looks at it here. */
const onnx = Uint8Array.of(8, 9);
const filesOf = (texts: Record<string, string>): ModelFiles => ({
  bytes: vi.fn(async () => onnx),
  text: vi.fn(async (path) => texts[path]),
});

beforeEach(() => {
  engine.runs = [];
  engine.create.mockClear();
  vi.stubGlobal("self", {
    location: new URL("https://cliprune.example/worker.js"),
    crossOriginIsolated: true,
  });
  vi.stubGlobal("navigator", { hardwareConcurrency: 8 });
});
afterEach(() => vi.unstubAllGlobals());

describe("Cohere Transcribe", () => {
  const vocab = ["▁", "▁Hi", "▁the", "re", ".", "未", "知"];
  const signals = [
    ...["<|endoftext|>", "<|startofcontext|>", "<|startoftranscript|>"],
    ...["<|pnc|>", "<|verbatim|>", "<|en|>", "<|ja|>"],
  ];
  const idOf = (token: string) => [...vocab, ...signals].indexOf(token);
  const labels = ["h", "i", "t", "r", "▁"];
  const files = () =>
    filesOf({
      "tokenizer.json": JSON.stringify({
        model: { vocab: Object.fromEntries(vocab.map((t, id) => [t, id])) },
        added_tokens: signals.map((content, at) => ({
          ...{ content, id: vocab.length + at },
        })),
      }),
      "alignment_tokenizer/tokenizer.json": JSON.stringify({
        model: {
          vocab: Object.fromEntries(labels.map((label, id) => [label, id])),
          merges: [],
        },
      }),
    });
  /** Hears one label per moment of 80 ms, and then writes these tokens. */
  function hear(moments: number[], tokens: string[]) {
    const asked: number[][] = [];
    const pasts: number[] = [];
    const scores = moments.flatMap((label) =>
      labels.map((_, at) => (at === label ? -0.1 : -6)),
    );
    engine.runs = [
      ({ input_features: { dims } }: Feeds) => ({
        cross_k_0: { data: [], dims },
        timestamp_logprobs: {
          data: Float32Array.from(scores),
          dims: [1, moments.length, labels.length],
        },
      }),
      ({ input_ids, past_k_0, cross_k_0 }: Feeds) => {
        expect(cross_k_0.dims[2]).toBe(128);
        const before = pasts.length;
        asked.push(Array.from(input_ids.data, Number));
        pasts.push(past_k_0.dims[2]);
        const next = idOf(tokens[before] ?? "<|endoftext|>");
        return {
          logits: {
            data: Float32Array.from({ length: 14 }, (_, at) =>
              at === next ? 5 : 0,
            ),
          },
          present_k_0: { data: [], dims: [1, 4, before + 1, 128] },
        };
      },
    ];
    return { asked, pasts };
  }

  it("writes token by token, and finds the words in the sound", async () => {
    // "Hi" is said at 0.08 s, and "there" at 0.4 s.
    const { asked, pasts } = hear(
      [4, 0, 1, 4, 4, 2, 0, 3, 4, 4],
      ["▁Hi", "▁the", "re", "."],
    );
    const { listen } = await openRecognizer(
      getSpeechModel("cohere"),
      files(),
      "english",
    );
    const words = await listen(voice(0.8));
    expect(words.map(({ text }) => text)).toEqual(["Hi", "there."]);
    expect(words[0].start).toBeCloseTo(0.08);
    expect(words[0].end).toBeCloseTo(0.24);
    expect(words[1].start).toBeCloseTo(0.4);
    expect(words[1].end).toBeCloseTo(0.64);
    const request = [
      ...["▁", "<|startofcontext|>", "<|startoftranscript|>"],
      ...["<|pnc|>", "<|verbatim|>", "<|en|>"],
    ];
    expect(asked[0]).toEqual(request.map(idOf));
    expect(asked.slice(1)).toEqual(
      ["▁Hi", "▁the", "re", "."].map((token) => [idOf(token)]),
    );
    // It remembers what it has written.
    expect(pasts).toEqual([0, 1, 2, 3, 4]);
  });
  it("only uses the engine that comes with the app, and not all of a computer", async () => {
    hear([4], []);
    await openRecognizer(getSpeechModel("cohere"), files(), "japanese");
    expect(engine.env.wasm).toEqual({
      wasmPaths: {
        mjs: "https://cliprune.example/speech-engine/1.2.3/ort-wasm-simd-threaded.mjs",
        wasm: "https://cliprune.example/speech-engine/1.2.3/ort-wasm-simd-threaded.wasm",
      },
      numThreads: 4,
    });
    const [, options] = engine.create.mock.calls[0];
    expect(options).toEqual({
      executionProviders: ["wasm"],
      externalData: [{ path: "weights", data: onnx }],
    });
    vi.stubGlobal("navigator", { hardwareConcurrency: 2 });
    hear([4], []);
    await openRecognizer(getSpeechModel("cohere"), files(), "english");
    expect(engine.env.wasm.numThreads).toBe(1);
  });
  it("says nothing when nobody does", async () => {
    hear([4, 4, 4], []);
    const { listen } = await openRecognizer(
      getSpeechModel("cohere"),
      files(),
      "english",
    );
    expect(await listen(voice(0.3))).toEqual([]);
    expect(await listen(new Float32Array(50))).toEqual([]);
  });
  it("does not go round in circles", async () => {
    const { asked } = hear(
      [4, 0, 1, 4],
      ["▁Hi", ...Array<string>(400).fill("re")],
    );
    const { listen } = await openRecognizer(
      getSpeechModel("cohere"),
      files(),
      "english",
    );
    const words = await listen(voice(0.4));
    expect(words.map(({ text }) => text)).toEqual(["Hire"]);
    expect(asked.length).toBeLessThan(40);
  });
  it("needs a language that it knows", async () => {
    await expect(
      openRecognizer(getSpeechModel("cohere"), files(), "klingon"),
    ).rejects.toThrow("does not know this language");
  });
});

it("notices tokens that only repeat the ones before them", () => {
  const some = (count: number, ...tokens: number[]) =>
    Array.from({ length: count }, () => tokens).flat();
  expect(repeatedTokens([1, 2, 3])).toBe(0);
  // "No, no, no, no, no!" is nothing special.
  expect(repeatedTokens([9, ...some(6, 1, 2)])).toBe(0);
  expect(repeatedTokens([9, ...some(25, 1)])).toBe(24);
  expect(repeatedTokens([9, ...some(13, 1, 2)])).toBe(24);
  expect(repeatedTokens([9, ...some(5, 1, 2, 3, 4, 5, 6, 7, 8)])).toBe(32);
});

describe("models that write as they listen", () => {
  const letters = ["▁", "a", "b", "▁c", ".", "<unk>", "<blk>"];
  const [SPACE, A, B, C, DOT, UNKNOWN, NONE] = letters.keys();

  it("name letters, which become words", () => {
    const spikes = [NONE, A, A, NONE, A, B, SPACE, B, C, NONE, A, DOT, UNKNOWN];
    const words = wordsFromSpikes(spikes, letters);
    expect(words.map(({ text }) => text)).toEqual(["aab", "b", "ca."]);
    expect(words[0].first).toBeCloseTo(0.04);
    expect(words[0].last).toBeCloseTo(0.24);
    // Nobody says a full stop.
    expect(words[2].last).toBeCloseTo(0.44);
    expect(wordsFromSpikes([SPACE, DOT], letters)).toMatchObject([
      { text: ".", says: false },
    ]);
  });

  const list = (some: string[]) =>
    some.map((letter, id) => `${letter} ${id}\n`).join("");
  it("can be IndicConformer, which hears everybody equally loud", async () => {
    const heard: number[] = [];
    engine.runs = [
      ({ pcm: { data, dims } }: Feeds) => {
        expect(dims).toEqual([1, RATE]);
        heard.push(Math.max(...Array.from(data, Number)));
        const ids = [3, 0, 0, 1, 1, 3, 3, 3, 2, 3];
        return { ids: { data: ids.map(BigInt), dims: [1, ids.length] } };
      },
    ];
    const { listen } = await openRecognizer(
      getSpeechModel("indic"),
      filesOf({
        "onnx/indic-hi/tokens.txt": list(["▁यह", "▁", "है", "<blk>"]),
      }),
      "hindi",
    );
    const loud = await listen(voice(1));
    engine.runs = [];
    const quiet = await listen(voice(1, 0.003));
    expect(quiet).toEqual(loud);
    expect(loud.map(({ text }) => text)).toEqual(["यह", "है।"]);
    expect(heard[0]).toBeCloseTo(heard[1], 4);
  });
  it("can be GigaAM, which sees bands of tones", async () => {
    engine.runs = [
      ({ features, feature_lengths }: Feeds, wanted?: string[]) => {
        expect(features.dims).toEqual([1, 64, 99]);
        expect(feature_lengths.data[0]).toBe(99n);
        expect(wanted).toEqual(["e2e_log_probs"]);
        const spikes = [3, 1, 3, 2, 3, 0, 1, 3];
        return {
          e2e_log_probs: {
            data: Float32Array.from(
              spikes.flatMap((spike) =>
                [0, 1, 2, 3].map((id) => (id === spike ? 0 : -9)),
              ),
            ),
            dims: [1, spikes.length, 4],
          },
        };
      },
    ];
    const { listen } = await openRecognizer(
      getSpeechModel("gigaam"),
      filesOf({ "v4_ctc_e2e_vocab.txt": list(["▁", "Д", "а", "<blk>"]) }),
      "russian",
    );
    const words = await listen(voice(1));
    expect(words.map(({ text }) => text)).toEqual(["Да", "Д"]);
    expect(words[0].end).toBeLessThanOrEqual(words[1].start);
  });
});
