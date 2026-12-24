import { wordsOf } from "./sentences";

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
/** Wrap at words, and at characters for long URLs or scripts without spaces. */
export function wrapCaption(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): CaptionLine[] {
  const lines: CaptionLine[] = [];
  let words: CaptionWord[] = [];
  const flush = () => {
    if (words.length)
      lines.push({ text: words.map((w) => w.text).join(" "), words });
    words = [];
  };
  wordsOf(text).forEach((token, index) => {
    if (measure(token) > maxWidth) {
      flush();
      let part = "";
      for (const char of graphemes(token)) {
        if (part && measure(part + char) > maxWidth) {
          words = [{ text: part, index }];
          flush();
          part = char;
        } else part += char;
      }
      if (part) words = [{ text: part, index }];
    } else {
      if (
        words.length &&
        measure([...words.map((w) => w.text), token].join(" ")) > maxWidth
      )
        flush();
      words.push({ text: token, index });
    }
  });
  flush();
  return lines;
}
/**
 * The same in lines of about the same width, so that no word is left alone on
 * the last one. There are as many of them, and no word is broken for it.
 */
export function wrapEvenly(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): CaptionLine[] {
  let lines = wrapCaption(text, maxWidth, measure);
  const { length } = lines;
  if (length < 2) return lines;
  const words = wordsOf(text).map(measure);
  /** One needs more lines than there are, and the other does not. */
  let narrow = Math.max(0, ...words.filter((width) => width <= maxWidth));
  let wide = maxWidth;
  // A line does not have to be even to the pixel.
  while (wide - narrow > maxWidth / 100) {
    const middle = (narrow + wide) / 2;
    const tried = wrapCaption(text, middle, measure);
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
