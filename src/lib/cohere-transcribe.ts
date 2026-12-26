import { Tensor } from "onnxruntime-web/wasm";
import { COHERE_VIEW, createMelBands } from "./mel-bands";
import type { ModelFiles } from "./model-files";
import { mostLikely, numbersIn, openModel, type Tensors } from "./onnx-model";
import { LONG_WINDOWS, type Recognizer } from "./recognize-speech";
import { wordsOf } from "./sentences";
import { speechLanguageCode } from "./speech-models";
import { createTokenReader, type TokenVocabulary } from "./speech-tokens";
import { alignLabels, createLabelReader } from "./word-alignment";
import type { LabelVocabulary } from "./word-alignment";
import { phrasesOf } from "./word-pieces";
import { timeWords } from "./word-spans";

/**
 * Cohere Transcribe 2.0 Nano. One part of it hears some seconds of sound as a
 * whole, and another one writes down what was said, token by token. The first
 * one also tells which sounds are heard at what time, so that the words can be
 * found there again.
 */

/** Each moment that it tells sounds apart in, in seconds. */
const MOMENT = 0.08;
/** Nobody says more than that in a window. */
const MOST_TOKENS = 448;
/** What the part that writes remembers of each token. */
const [LAYERS, HEADS, WIDTH] = [4, 4, 128];
/** With punctuation, and with every "um". */
const REQUEST = [
  "▁",
  "<|startofcontext|>",
  "<|startoftranscript|>",
  "<|pnc|>",
  "<|verbatim|>",
];
const END = "<|endoftext|>";

/** The tensors whose names begin like that, along with what comes after. */
const named = (tensors: Tensors, from: string, to = from): Tensors =>
  Object.fromEntries(
    Object.entries(tensors)
      .filter(([name]) => name.startsWith(from))
      .map(([name, tensor]) => [to + name.slice(from.length), tensor]),
  );

/** Noise can make a model write the same few tokens again and again. */
const LONGEST_LOOP = 12;
const LEAST_REPEATED = 24;
/** How many tokens at the end only repeat the ones before them. */
export function repeatedTokens(tokens: readonly number[]): number {
  for (let size = 1; size <= LONGEST_LOOP; size++) {
    let same = 0;
    while (
      same < tokens.length - size &&
      tokens[tokens.length - 1 - same] ===
        tokens[tokens.length - 1 - same - size]
    )
      same++;
    if (same >= Math.max(LEAST_REPEATED, size * 4)) return same;
  }
  return 0;
}

export async function openCohere(
  files: ModelFiles,
  language: string,
): Promise<Recognizer> {
  const [vocabulary, labels] = await Promise.all(
    ["tokenizer.json", "alignment_tokenizer/tokenizer.json"].map(
      async (path) => JSON.parse(await files.text(path)) as unknown,
    ),
  );
  const { idOf, textOf } = createTokenReader(vocabulary as TokenVocabulary);
  const request = [...REQUEST, `<|${speechLanguageCode(language)}|>`].map(idOf);
  const end = idOf(END);
  // One after the other, so that not both files are in memory at once.
  const hearing = await openModel(await files.bytes("onnx/encoder_int8h.onnx"));
  const writing = await openModel(await files.bytes("onnx/decoder_int8.onnx"));
  const see = createMelBands(COHERE_VIEW);

  async function write(heard: Tensors): Promise<number[]> {
    const none = [1, HEADS, 0, WIDTH];
    const nothing = new Tensor("float32", new Float32Array(), none);
    let past: Tensors = Object.fromEntries(
      Array.from({ length: LAYERS }, (_, layer) => [
        [`past_k_${layer}`, nothing],
        [`past_v_${layer}`, nothing],
      ]).flat(),
    );
    const tokens: number[] = [];
    let next = request;
    while (tokens.length < MOST_TOKENS) {
      const ids = BigInt64Array.from(next, BigInt);
      const { logits, ...rest } = await writing.run({
        input_ids: new Tensor("int64", ids, [1, ids.length]),
        ...past,
        ...heard,
      });
      const token = mostLikely(numbersIn(logits));
      if (token === end) break;
      tokens.push(token);
      const repeated = repeatedTokens(tokens);
      if (repeated) return tokens.slice(0, -repeated);
      next = [token];
      past = named(rest, "present_", "past_");
    }
    return tokens;
  }

  let read: ReturnType<typeof createLabelReader> | undefined;
  const listen: Recognizer["listen"] = async (samples) => {
    const { data, frames } = see(samples);
    if (!frames) return [];
    const heard = await hearing.run({
      input_features: new Tensor("float32", data, [
        1,
        frames,
        COHERE_VIEW.bands,
      ]),
    });
    const tokens = await write(named(heard, "cross_"));
    // Japanese and Chinese have no spaces, but words that belong together.
    const words = wordsOf(textOf(tokens)).flatMap(phrasesOf);
    if (!words.length) return [];
    const { dims } = heard.timestamp_logprobs as Tensor;
    const [, moments, classes] = dims;
    const blank = classes - 1;
    read ??= createLabelReader(labels as LabelVocabulary, blank);
    const spoken = words.map(read);
    const spans = alignLabels(
      {
        data: numbersIn(heard.timestamp_logprobs),
        ...{ frames: moments, classes, blank },
      },
      spoken.flat(),
    );
    return timeWords(
      words,
      spoken.map(({ length }) => length),
      spans?.map(([from, to]) => [from * MOMENT, to * MOMENT]),
      samples.length / 16000,
    );
  };
  return { listen, windows: LONG_WINDOWS };
}
