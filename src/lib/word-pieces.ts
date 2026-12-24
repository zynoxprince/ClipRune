import { wordsOf } from "./sentences";
import { hasUnspacedWords } from "./word-likeness";

/** A piece of a text that stays together. */
export type Piece = {
  text: string;
  /** Whether a space comes before it. */
  isApart: boolean;
};

const segmenters = new Map<string | undefined, Intl.Segmenter>();
/** What a dictionary knows as words, or single signs without one. */
function segmentsOf(text: string, language?: string): string[] {
  if (typeof Intl.Segmenter !== "function") return Array.from(text);
  let segmenter = segmenters.get(language);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(language, { granularity: "word" });
    segmenters.set(language, segmenter);
  }
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

const OPENS = /^[\p{Ps}\p{Pi}¿¡]+$/u;
/** The words of a text, also where no spaces are between them. */
export const piecesOf = (text: string, language?: string): Piece[] =>
  wordsOf(text).flatMap((word) => {
    if (!hasUnspacedWords(word)) return [{ text: word, isApart: true }];
    const pieces: Piece[] = [];
    let opening = "";
    for (const segment of segmentsOf(word, language)) {
      const last = pieces[pieces.length - 1];
      if (/[\p{L}\p{N}]/u.test(segment)) {
        pieces.push({ text: opening + segment, isApart: !last });
        opening = "";
      } else if (OPENS.test(segment) || !last) opening += segment;
      else last.text += segment;
    }
    // Something has been opened, and nothing follows.
    if (pieces.length) pieces[pieces.length - 1].text += opening;
    else pieces.push({ text: opening, isApart: true });
    return pieces;
  });

/** Particles and endings, which belong to the word before them. */
const FOLLOWS =
  /^(?:[\p{Script=Hiragana}ー]+|[的地得了着过過们們吗嗎呢吧啊呀啦嘛])\P{L}*$/u;
/** What they can follow: a word, also one in quotes, but no comma. */
const GOES_ON = /[\p{L}\p{Pe}\p{Pf}]$/u;
/** The other way around: a polite sign before a word of Japanese. */
const LEADS = /^[おご]$/u;
/**
 * Pieces of one word that somebody can read without the next one: "私の" and
 * "3人", but never "私" and then "の".
 */
export function phrasesOf(word: string): string[] {
  const phrases: string[] = [];
  let leading = "";
  for (const { text } of piecesOf(word)) {
    if (LEADS.test(text)) {
      leading += text;
      continue;
    }
    const before = phrases[phrases.length - 1] ?? "";
    const whole = leading + text;
    leading = "";
    if (/\p{N}$/u.test(before) || (GOES_ON.test(before) && FOLLOWS.test(whole)))
      phrases[phrases.length - 1] += whole;
    else phrases.push(whole);
  }
  if (leading) phrases.push(leading);
  return phrases;
}
