import {
  loudnessOf,
  quietestStep,
  STEPS,
  stretchesOf,
  type Stretch,
} from "./speech-pauses";
import type { Word } from "./types";

/** A word, and between which moments its letters were noticed. */
export type Spoken = {
  text: string;
  first: number;
  last: number;
  /** Signs are written without anybody saying them. */
  says: boolean;
};

/** Shorter silences are a part of speech, as before a "p" or a "t". */
const SHORTEST_PAUSE = 15;
/** A word that begins, or ends, this close to a pause does so right there. */
const NEAR = 40;
/** Nobody says a word in less. */
const SHORTEST_WORD = 4;

/** A sign that stands alone belongs to the word before it, or after it. */
function withSigns(spoken: readonly Spoken[]): Spoken[] {
  const words: Spoken[] = [];
  let opening = "";
  for (const word of spoken) {
    const before = words.at(-1);
    if (word.says) {
      words.push({ ...word, text: opening + word.text });
      opening = "";
    } else if (before) before.text += ` ${word.text}`;
    else opening += `${word.text} `;
  }
  return words;
}

/**
 * Finds out from the sound where words begin and end, when it is only known
 * around which moments they were noticed. Nobody talks in a pause. Where there
 * is none between two words, one ends and the other begins when it is quietest.
 */
export function placeWords(
  spoken: readonly Spoken[],
  samples: Float32Array,
  /** How many seconds later than it is said a model notices something. */
  lag: number,
): Word[] {
  const loudness = loudnessOf(samples);
  const stretches = stretchesOf(loudness, SHORTEST_PAUSE);
  if (!stretches.length) return [];
  const stepOf = (time: number) =>
    Math.max(0, Math.round((time - lag) * STEPS));
  /** How far a word is from a stretch, or how much of it is in there. */
  const distance = (word: Stretch, { start, end }: Stretch) =>
    Math.max(word.start, start) - Math.min(word.end, end);
  let current = 0;
  const placed = withSigns(spoken).map(({ text, first, last }) => {
    const start = stepOf(first);
    const own = { start, end: Math.max(start + SHORTEST_WORD, stepOf(last)) };
    // They come one after the other, so none is in an earlier stretch again.
    for (let next = current + 1; next < stretches.length; next++) {
      const gain =
        distance(own, stretches[current]) - distance(own, stretches[next]);
      if (gain > 0) current = next;
      if (stretches[next].start > own.end) break;
    }
    const { start: from, end: to } = stretches[current];
    return {
      ...{ text, stretch: current },
      start: Math.min(Math.max(own.start, from), to),
      end: Math.min(Math.max(own.end, from), to),
    };
  });
  placed.forEach((word, index) => {
    const { start, end } = stretches[word.stretch];
    const before = placed[index - 1];
    const after = placed[index + 1];
    if (before?.stretch !== word.stretch && word.start - start < NEAR)
      word.start = start;
    if (after?.stretch !== word.stretch) {
      if (end - word.end < NEAR) word.end = end;
      return;
    }
    const middle = Math.floor((word.end + after.start) / 2);
    const quietest = quietestStep(loudness, word.end, after.start, middle);
    word.end = Math.max(quietest, word.start + SHORTEST_WORD);
    after.start = word.end;
    after.end = Math.max(after.end, after.start + SHORTEST_WORD);
  });
  return placed.map(({ text, start, end }) => ({
    ...{ text, start: start / STEPS },
    end: Math.max(end, start + SHORTEST_WORD) / STEPS,
  }));
}
