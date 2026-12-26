import { Tensor } from "onnxruntime-web/wasm";
import { endHindiSentences } from "./hindi-sentences";
import { createMelBands, GIGAAM_VIEW } from "./mel-bands";
import type { ModelFiles } from "./model-files";
import { mostLikely, numbersIn, openModel } from "./onnx-model";
import { PAUSE_WINDOWS } from "./quiet-windows";
import type { Recognizer } from "./recognize-speech";
import { loudnessOf, voiceIn } from "./speech-pauses";
import { placeWords, type Spoken } from "./word-places";

/**
 * Models that write as they listen. For each moment they name the letters that
 * are heard there, or none at all. That takes one step where others need many,
 * and leaves a short spike in the middle of every sound.
 */

/** Each moment that they tell letters apart in, in seconds. */
const MOMENT = 0.04;
/** GigaAM notices letters this much later than they are said, more or less. */
const GIGAAM_LAG = 0.12;
/** IndicConformer understands less of a voice that is not as loud as this. */
const USUAL_VOICE = 0.04;
/** What comes before each word, in place of the space. */
const SPACE = "▁";
const LETTER = /[\p{L}\p{N}]/u;

/** Every line has some letters and their number, in this order. */
const lettersIn = (list: string): string[] =>
  list
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(0, line.lastIndexOf(" ")));

/** The words that these letters are, and between which moments. */
export function wordsFromSpikes(
  spikes: ArrayLike<number | bigint>,
  letters: readonly string[],
): Spoken[] {
  const blank = letters.length - 1;
  const words: Spoken[] = [];
  let isNew = true;
  let before = blank;
  for (let at = 0; at < spikes.length; at++) {
    const spike = Number(spikes[at]);
    const isSame = spike === before;
    before = spike;
    const letter = letters[spike] ?? "";
    if (spike === blank || letter === "<unk>") continue;
    const time = { first: at * MOMENT, last: (at + 1) * MOMENT };
    const word = words.at(-1);
    if (isSame) {
      if (word && LETTER.test(letter)) word.last = time.last;
      continue;
    }
    const text = letter.replace(SPACE, "");
    if (letter !== text) isNew = true;
    if (!text) continue;
    // A sign says nothing. One of its own belongs to the word before it.
    const says = LETTER.test(text);
    if (isNew || !word) {
      words.push({ text, ...time, says });
      isNew = false;
    } else {
      word.text += text;
      if (says && !word.says) word.first = time.first;
      if (says) word.last = time.last;
      word.says ||= says;
    }
  }
  return words;
}

/** AI4Bharat's IndicConformer, which gets the sound as it is. */
export async function openIndicConformer(
  files: ModelFiles,
): Promise<Recognizer> {
  const letters = lettersIn(await files.text("onnx/indic-hi/tokens.txt"));
  const model = await openModel(
    await files.bytes("onnx/indic-hi/model.int8.onnx"),
  );
  const listen: Recognizer["listen"] = async (samples) => {
    const gain = USUAL_VOICE / Math.max(voiceIn(loudnessOf(samples)), 1e-4);
    const raised = samples.map((sample) => sample * gain);
    const { ids } = await model.run({
      pcm: new Tensor("float32", raised, [1, raised.length]),
    });
    const spikes = (ids as Tensor).data as BigInt64Array;
    return endHindiSentences(
      placeWords(wordsFromSpikes(spikes, letters), samples, 0),
    );
  };
  return { listen, windows: PAUSE_WINDOWS };
}

/** GigaAM v4, by the makers of a Russian assistant. */
export async function openGigaam(files: ModelFiles): Promise<Recognizer> {
  const letters = lettersIn(await files.text("v4_ctc_e2e_vocab.txt"));
  const model = await openModel(await files.bytes("v4_ctc.int8.onnx"));
  const see = createMelBands(GIGAAM_VIEW);
  const listen: Recognizer["listen"] = async (samples) => {
    const { data, frames } = see(samples);
    if (!frames) return [];
    const { bands } = GIGAAM_VIEW;
    // This one wants to have it moment after moment, band by band.
    const turned = new Float32Array(data.length);
    for (let frame = 0; frame < frames; frame++)
      for (let band = 0; band < bands; band++)
        turned[band * frames + frame] = data[frame * bands + band];
    const { e2e_log_probs: scores } = await model.run(
      {
        features: new Tensor("float32", turned, [1, bands, frames]),
        feature_lengths: new Tensor(
          "int64",
          BigInt64Array.of(BigInt(frames)),
          [1],
        ),
      },
      ["e2e_log_probs"],
    );
    const [, moments, classes] = scores.dims;
    const all = numbersIn(scores);
    const spikes = Array.from({ length: moments }, (_, at) =>
      mostLikely(all, at * classes, (at + 1) * classes),
    );
    return placeWords(wordsFromSpikes(spikes, letters), samples, GIGAAM_LAG);
  };
  return { listen, windows: PAUSE_WINDOWS };
}
