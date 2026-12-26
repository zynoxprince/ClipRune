import type { Word } from "./types";
import { spread } from "./word-times";

/** From one moment to another, in seconds. */
export type Span = [start: number, end: number];

/**
 * Words with their times, from those of the sounds that each of them has. A
 * sign on its own has none, and belongs to the word before it.
 */
export function timeWords(
  words: readonly string[],
  /** How many of the sounds are those of each word. */
  counts: readonly number[],
  /** Nothing when nobody knows, so that it has to be guessed. */
  spans: readonly Span[] | undefined,
  /** Seconds in which all of them are said. */
  duration: number,
): Word[] {
  if (!spans)
    return spread(0, duration, words).map(([start, end], index) => ({
      text: words[index],
      ...{ start, end },
    }));
  const timed: Word[] = [];
  let opening = "";
  let at = 0;
  words.forEach((text, index) => {
    const own = spans.slice(at, (at += counts[index]));
    const before = timed.at(-1);
    if (own.length) {
      const [start] = own[0];
      const [, end] = own[own.length - 1];
      timed.push({ text: opening + text, start, end: Math.min(end, duration) });
      opening = "";
    } else if (before) before.text += ` ${text}`;
    else opening += `${text} `;
  });
  return timed.filter(({ start, end }) => end > start);
}
