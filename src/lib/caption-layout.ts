import { wordsOf } from "./sentences";
import { phrasesOf, piecesOf } from "./word-pieces";

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;
/** What people see as single characters, combined emoji included. */
export const graphemes = (text: string): string[] =>
  segmenter
    ? Array.from(segmenter.segment(text), ({ segment }) => segment)
    : Array.from(text);
export type CaptionWord = { text: string; index: number };
export type CaptionLine = { text: string; words: CaptionWord[] };

/** Where a word can end on one row and go on in the next, from best to worst. */
const DIVISIONS = [
  // Hyphens and addresses: "example.com/" and then "recipes".
  (word: string) => word.split(/(?<=[-–—/?&])(?=[^-–—/?&])/u),
  phrasesOf,
  (word: string) => piecesOf(word).map(({ text }) => text),
  graphemes,
];
/** Parts of a word that fit into a row. Most words have only one. */
const partsOf = (
  word: string,
  fits: (text: string) => boolean,
  [divide, ...worse] = DIVISIONS,
): string[] =>
  !divide || fits(word)
    ? [word]
    : divide(word).flatMap((part) => partsOf(part, fits, worse));
type Measure = (text: string) => number;
/** The parts of each word that go into rows of this width. */
const dividedFor = (text: string, maxWidth: number, measure: Measure) =>
  wordsOf(text).map((word) =>
    partsOf(word, (part) => measure(part) <= maxWidth),
  );
function fillRows(
  divided: readonly string[][],
  maxWidth: number,
  measure: Measure,
): CaptionLine[] {
  const lines: CaptionLine[] = [];
  let words: CaptionWord[] = [];
  const textOf = (words: readonly CaptionWord[]) =>
    words.map(({ text }) => text).join(" ");
  const flush = () => {
    if (words.length) lines.push({ text: textOf(words), words });
    words = [];
  };
  divided.forEach((parts, index) => {
    // A word that needs several rows begins on one of its own.
    if (parts.length > 1) flush();
    parts.forEach((part, at) => {
      const alone = { text: part, index };
      const more = at
        ? [{ text: words[0].text + part, index }]
        : [...words, alone];
      const isFull = measure(textOf(more)) > maxWidth;
      if (isFull) flush();
      words = isFull ? [alone] : more;
    });
  });
  flush();
  return lines;
}
/**
 * Wraps at words. Only one that is wider than a row is divided, such as a long
 * address, or a sentence in a script that has no spaces.
 */
export const wrapCaption = (
  text: string,
  maxWidth: number,
  measure: Measure,
): CaptionLine[] =>
  fillRows(dividedFor(text, maxWidth, measure), maxWidth, measure);
/**
 * The same in lines of about the same width, so that no word is left alone on
 * the last one. There are as many of them, and no word is broken for it.
 */
export function wrapEvenly(
  text: string,
  maxWidth: number,
  measure: Measure,
): CaptionLine[] {
  const divided = dividedFor(text, maxWidth, measure);
  let lines = fillRows(divided, maxWidth, measure);
  const { length } = lines;
  if (length < 2) return lines;
  /** One needs more lines than there are, and the other does not. */
  let [narrow, wide] = [0, maxWidth];
  // A line does not have to be even to the pixel.
  while (wide - narrow > maxWidth / 100) {
    const middle = (narrow + wide) / 2;
    const tried = fillRows(divided, middle, measure);
    if (tried.length > length) narrow = middle;
    else [wide, lines] = [middle, tried];
  }
  return lines;
}

export function captionDirection(text: string): "rtl" | "ltr" {
  for (const character of text) {
    if (/\p{L}/u.test(character))
      return /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(character)
        ? "rtl"
        : "ltr";
  }
  return "ltr";
}
