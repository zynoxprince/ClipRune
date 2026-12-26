/** Letters as the timing part of a speech model knows them. */
export type LabelReader = (word: string) => number[];

const DIGIT_BEFORE = /[\p{Nd}\p{No}]$/u;
const DIGIT_AFTER = /^[\p{Nd}\p{No}]/u;
/** Lower case and without signs, but the point in 2.5 stays. */
function bareLetters(word: string): string {
  const text = word
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll("ς", "σ")
    // The Arabic sign for it.
    .replace(/(?<=[\p{Nd}\p{No}])\u066b(?=[\p{Nd}\p{No}])/gu, ".")
    .replace(/\s+/g, " ");
  return text
    .replace(/[\p{C}\p{P}\p{S}]/gu, (sign, at: number) =>
      sign === "." &&
      DIGIT_BEFORE.test(text.slice(0, at)) &&
      DIGIT_AFTER.test(text.slice(at + 1))
        ? sign
        : "",
    )
    .trim();
}

export type LabelVocabulary = {
  model: {
    vocab: Record<string, number>;
    /** Pairs that become one label, the most common ones first. */
    merges: readonly (string | readonly [string, string])[];
  };
};
/** What comes before each word, in place of the space. */
const SPACE = "▁";

/** Reads the labels of words from the vocabulary that comes with a model. */
export function createLabelReader(
  { model: { vocab, merges } }: LabelVocabulary,
  /** Stands for "nothing is said", and is no part of a word. */
  blank: number,
): LabelReader {
  const ranks = new Map(
    merges.map((pair, rank) => [
      typeof pair === "string" ? pair : pair.join(" "),
      rank,
    ]),
  );
  const bytes = new TextEncoder();
  const ownLabels = (part: string) =>
    part in vocab
      ? [vocab[part]]
      : [...bytes.encode(part)].flatMap((byte) => {
          const name = byte.toString(16).toUpperCase().padStart(2, "0");
          return vocab[`<0x${name}>`] ?? [];
        });
  return (word) => {
    const letters = bareLetters(word);
    if (!letters) return [];
    let parts = [...(SPACE + letters.replaceAll(" ", SPACE))];
    while (true) {
      let best = Infinity;
      let pair: [string, string] | undefined;
      for (let i = 1; i < parts.length; i++) {
        const rank = ranks.get(`${parts[i - 1]} ${parts[i]}`) ?? Infinity;
        if (rank < best) {
          best = rank;
          pair = [parts[i - 1], parts[i]];
        }
      }
      if (!pair) break;
      const joined: string[] = [];
      for (let i = 0; i < parts.length; i++)
        if (parts[i] === pair[0] && parts[i + 1] === pair[1])
          joined.push(parts[i++] + parts[i]);
        else joined.push(parts[i]);
      parts = joined;
    }
    return parts.flatMap(ownLabels).filter((label) => label !== blank);
  };
}

export type LabelScores = {
  /** The logarithm of how likely each label is, moment after moment. */
  data: Float32Array;
  frames: number;
  classes: number;
  blank: number;
};
/** How a moment was reached: from itself, the one before, or over a blank. */
const [STAYED, STEPPED, SKIPPED] = [0, 1, 2];

/**
 * The most likely way through a sound for labels that are known to be in it, in
 * this order. Returns the first moment and the end of each, or nothing if there
 * are more of them than anybody can say in that time.
 */
export function alignLabels(
  { data, frames, classes, blank }: LabelScores,
  labels: readonly number[],
): [number, number][] | undefined {
  if (!labels.length) return [];
  // The same label twice needs a blank in between.
  const repeats = labels.filter((label, i) => label === labels[i - 1]).length;
  const needed = labels.length + repeats;
  // Somebody who talks very fast has two labels in one moment.
  const split = [1, 2].find((parts) => frames * parts >= needed);
  if (!split) return;
  const steps = frames * split;
  // Between, before and after all labels there can be a blank.
  const states = 2 * labels.length + 1;
  const labelOf = (state: number) =>
    state % 2 ? labels[(state - 1) / 2] : blank;
  const came = new Uint8Array(steps * states);
  let before = new Float64Array(states).fill(-Infinity);
  let now = new Float64Array(states);
  before[0] = data[blank];
  before[1] = data[labels[0]];
  for (let step = 1; step < steps; step++) {
    const row = Math.floor(step / split) * classes;
    for (let state = 0; state < states; state++) {
      let score = before[state];
      let way = STAYED;
      if (state > 0 && before[state - 1] > score) {
        score = before[state - 1];
        way = STEPPED;
      }
      if (
        state % 2 &&
        state > 1 &&
        labelOf(state) !== labelOf(state - 2) &&
        before[state - 2] > score
      ) {
        score = before[state - 2];
        way = SKIPPED;
      }
      now[state] = score + data[row + labelOf(state)];
      came[step * states + state] = way;
    }
    [before, now] = [now, before];
  }
  let state = states - (before[states - 1] >= before[states - 2] ? 1 : 2);
  const spans = labels.map((): [number, number] => [Infinity, 0]);
  for (let step = steps - 1; step >= 0; step--) {
    if (state % 2) {
      const span = spans[(state - 1) / 2];
      span[0] = step / split;
      span[1] = Math.max(span[1], (step + 1) / split);
    }
    state -= came[step * states + state];
  }
  return spans;
}
