import { translate } from "./caption-languages";
import { normalizeToken } from "./emphasis";
import type { LanguageName } from "./languages";
import { wordsOf } from "./sentences";
import type { Cue } from "./types";

export type FindOptions = {
  matchCase?: boolean;
  wholeWords?: boolean;
  /**
   * Looks into what captions say in this language, and nowhere else: a word can
   * mean something different in the others, where nobody sees that it changes.
   */
  language?: LanguageName;
};

/** Finds the typed text literally, whatever script it is written in. */
function pattern(find: string, { matchCase, wholeWords }: FindOptions): RegExp {
  const literal = find
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  const letter = "[\\p{L}\\p{N}\\p{M}_]";
  return new RegExp(
    wholeWords ? `(?<!${letter})${literal}(?!${letter})` : literal,
    matchCase ? "gu" : "giu",
  );
}

const textOf = (
  { text, translated }: Pick<Cue, "text" | "translated">,
  language: LanguageName | undefined,
) => (language ? (translated?.[language] ?? "") : text);

export function countMatches(
  cues: readonly Pick<Cue, "text" | "translated">[],
  find: string,
  options: FindOptions = {},
): number {
  if (!find.trim()) return 0;
  const matcher = pattern(find, options);
  return cues.reduce(
    (total, cue) =>
      total + (textOf(cue, options.language).match(matcher)?.length ?? 0),
    0,
  );
}

/** Replaces whole words in a text, which is in capitals where it was before. */
export const replaceWords = (text: string, find: string, words: string) =>
  text.replace(pattern(find, { wholeWords: true }), (found) => {
    if (found.length > 1 && found === found.toUpperCase())
      return words.toUpperCase();
    const isLow = words === words.toLowerCase();
    return isLow && /^\p{Lu}/u.test(found)
      ? words.replace(/^\p{L}/u, (letter) => letter.toUpperCase())
      : words;
  });

/**
 * Replace text in every caption. Captions left with nothing to say are
 * dropped, and highlighted words follow their new spelling. A translation with
 * nothing to say is dropped alone.
 */
export function replaceInCues(
  cues: readonly Cue[],
  find: string,
  replacement: string,
  options: FindOptions = {},
): { cues: Cue[]; count: number } {
  const count = countMatches(cues, find, options);
  if (!count) return { cues: [...cues], count };
  const matcher = pattern(find, options);
  const swap = (text: string) => text.replace(matcher, () => replacement);
  const { language } = options;
  return {
    count,
    cues: cues.flatMap((cue) => {
      const before = textOf(cue, language);
      const swapped = swap(before);
      if (swapped === before) return [cue];
      const text = swapped.replace(/ {2,}/g, " ").trim();
      if (language) return [translate(cue, language, text)];
      if (!text) return [];
      if (!cue.keywords) return [{ ...cue, text }];
      const present = new Set(wordsOf(text).map(normalizeToken));
      const keywords = cue.keywords
        .map((word) => (present.has(word) ? word : normalizeToken(swap(word))))
        .filter((word, index, all) => word && all.indexOf(word) === index)
        .filter((word) => present.has(word));
      return [{ ...cue, text, keywords }];
    }),
  };
}
