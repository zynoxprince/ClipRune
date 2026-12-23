import type { Captions, Comparison } from "./correct-captions";
import { isStopWord } from "./emphasis";
import { readWords, textOf, withCapital, type Heard } from "./follow-script";
import { compareWithNames } from "./name-captions";
import { withSpellings, type FoundName, type Spelling } from "./names";
import { wordsOf } from "./sentences";
import { likeness } from "./word-likeness";

/**
 * Whoever corrects a misheard name by hand wants it to be right everywhere.
 * This notices what was corrected, so that the rest can be offered.
 */

/** As many words can be a misheard name, or a name. */
const MOST = 4;
/**
 * From which likeness on it was misheard. Names can sound very different from
 * what a speech model has made of them, and other words are just reworded.
 */
const ALIKE = { name: 0.3, word: 0.66 };

const isCapital = ({ word }: Heard) => /^\p{Lu}/u.test(word);
/** Names have capitals where other words have none, or signs in them. */
const isNameLike = (words: readonly Heard[], heard: readonly Heard[]) =>
  words.some(
    (word) =>
      /[\p{Lu}\p{N}]|\p{L}[.\-]\p{L}/u.test(word.word.slice(1)) ||
      (isCapital(word) && !(word.begins && isCapital(heard[0]))),
  );
const isSmall = (words: readonly Heard[]) =>
  words.every(({ word }) => isStopWord(word));

export type Noticed = Pick<Spelling, "said" | "name"> & {
  /** A name that can be misheard in other videos as well. */
  isTerm: boolean;
};
/** What was corrected in a text, if a speech model may have misheard it. */
export function noticeCorrection(
  before: string,
  after: string,
): Noticed | undefined {
  const [old, now] = [before, after].map((text) => readWords(wordsOf(text)));
  const same = (one?: Heard, other?: Heard) => one?.word === other?.word;
  const least = Math.min(old.length, now.length);
  let first = 0;
  while (first < least && same(old[first], now[first])) first++;
  let last = 0;
  while (last < least - first && same(old.at(-1 - last), now.at(-1 - last)))
    last++;
  const [heard, written] = [old, now].map((words) =>
    words.slice(first, words.length - last),
  );
  for (const words of [heard, written])
    if (!words.length || words.length > MOST || isSmall(words)) return;
  const [letters, others] = [heard, written].map((words) =>
    words.map(({ letters }) => letters).join(""),
  );
  if (!letters || !others) return;
  const [said, name] = [heard, written].map(textOf);
  // Every sentence begins with a capital.
  if (written[0].begins && withCapital(said) === withCapital(name)) return;
  const isLike = isNameLike(written, heard);
  if (likeness(letters, others) < (isLike ? ALIKE.name : ALIKE.word)) return;
  // A notion is not always Notion.
  const isSameWord = withCapital(said) === name;
  return { said, name, isTerm: isLike && !isSameWord };
}

/** Where else the same was misheard, in captions with that correction. */
export function findMore(
  captions: Captions,
  { said, name }: Pick<Spelling, "said" | "name">,
): Pick<Comparison<FoundName>, "differences" | "correct"> & { count: number } {
  const known = withSpellings({ names: [name], spellings: [] }, [
    { said, name, isName: true },
  ]);
  const { differences, correct } = compareWithNames(captions, known);
  const same = differences.filter(({ same }) => same);
  return {
    differences: same,
    count: same.reduce((sum, { count }) => sum + count, 0),
    correct,
  };
}
