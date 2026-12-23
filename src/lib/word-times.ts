import type { QuietRange } from "./quiet";
import type { Cue, Project, Word } from "./types";
import { lettersOf } from "./word-likeness";

/** Captions are not always as exact as their words, but nearly. */
const WHOLE = 0.9;

/** Longer captions than this are whole texts, which nobody corrects. */
const LONGEST = 80;
/** From which share on a word belongs to a caption that says other words. */
const MOSTLY = 0.5;

/** Some words of a caption, and what was heard there. */
type Said = { heard: Word[]; written: string[] };
/** The words of both in order, with all that they have in common. */
function align(heard: Word[], written: readonly string[]): Said[] | null {
  if (!heard.length || heard.length > LONGEST || written.length > LONGEST)
    return null;
  const said = heard.map(({ text }) => lettersOf(text));
  const letters = written.map(lettersOf);
  /** How many words are the same from here on. */
  const same = Array.from({ length: said.length + 1 }, () =>
    new Array<number>(letters.length + 1).fill(0),
  );
  for (let i = said.length - 1; i >= 0; i--)
    for (let j = letters.length - 1; j >= 0; j--)
      same[i][j] =
        said[i] === letters[j]
          ? same[i + 1][j + 1] + 1
          : Math.max(same[i + 1][j], same[i][j + 1]);
  // A translation has hardly any of the words that were heard.
  const isSame = said.join("") === letters.join("");
  if (same[0][0] * 2 < Math.min(heard.length, written.length) && !isSame)
    return null;
  const pieces: Said[] = [];
  let other: Said = { heard: [], written: [] };
  const finish = () => {
    if (other.heard.length || other.written.length) pieces.push(other);
    other = { heard: [], written: [] };
  };
  for (let i = 0, j = 0; i < said.length || j < letters.length;) {
    if (said[i] === letters[j]) {
      finish();
      pieces.push({ heard: [heard[i++]], written: [written[j++]] });
    } else if (
      j === letters.length ||
      (i < said.length && same[i + 1][j] >= same[i][j + 1])
    )
      other.heard.push(heard[i++]);
    else other.written.push(written[j++]);
  }
  finish();
  // What nobody heard was said along with the word before it, or after it.
  return pieces.reduce<Said[]>((all, piece) => {
    const before = all.at(-1);
    if (before && (!piece.heard.length || !before.heard.length)) {
      before.heard.push(...piece.heard);
      before.written.push(...piece.written);
    } else all.push(piece);
    return all;
  }, []);
}

/** The words that are heard during some time, whole or in part. */
export function wordsDuring(
  words: readonly Word[] = [],
  { start, end }: Pick<Cue, "start" | "end">,
): Word[] {
  let low = 0;
  let high = words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (words[middle].start < start) low = middle + 1;
    else high = middle;
  }
  while (low > 0 && words[low - 1].end > start) low--;
  const during: Word[] = [];
  for (let at = low; at < words.length && words[at].start < end; at++)
    if (words[at].end > start && words[at].end > words[at].start)
      during.push(words[at]);
  return during;
}

/**
 * What was heard during a caption, along with what it says. Words that somebody
 * has corrected belong to the ones that were heard in their place. Null where a
 * caption says something else, such as a translation.
 */
export function followCaption(
  { words }: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end" | "speaker">,
  written: readonly string[],
): Said[] | null {
  const count = written.length;
  if (!words?.length || count < 1) return null;
  /** How much of each word is heard during the caption. */
  let heard = wordsDuring(words, cue).map((word) => ({
    word,
    share:
      (Math.min(word.end, cue.end) - Math.max(word.start, cue.start)) /
      (word.end - word.start),
  }));
  // Somebody else can talk at the same time, in a caption of their own.
  const own = heard.filter(({ word }) => word.speaker === cue.speaker);
  if (own.length) heard = own;
  // Whoever moves an edge a little changes when a caption is seen, but not
  // what it says. So its text tells whether a word at an edge is a part of it.
  const edges = heard
    .filter(({ share }) => share < WHOLE)
    .sort((a, b) => a.share - b.share)
    .slice(0, Math.max(0, heard.length - count));
  if (heard.length - edges.length !== count)
    return align(
      heard.filter(({ share }) => share >= MOSTLY).map(({ word }) => word),
      written,
    );
  return heard
    .filter((item) => !edges.includes(item))
    .map(({ word }, at) => ({ heard: [word], written: [written[at]] }));
}

/** Shares a time among words, as long ones take longer than short ones. */
export function spread(
  start: number,
  end: number,
  words: readonly string[],
): Array<[number, number]> {
  const total = words.reduce((sum, { length }) => sum + length, 0);
  let before = 0;
  return words.map(({ length }) => {
    const from = start + ((end - start) * before) / total;
    before += length;
    return [from, start + ((end - start) * before) / total];
  });
}

/** Adding up seconds leaves errors smaller than this. */
const TINY = 1e-6;
/**
 * The same for words that nobody has heard one by one. Where it is quiet, none
 * of them is said.
 */
export function spreadSpeech(
  start: number,
  end: number,
  words: readonly string[],
  quiet: readonly QuietRange[] = [],
): Array<[number, number]> {
  /** What is left of that time, each with the seconds that are left before. */
  const spoken: { from: number; seconds: number; before: number }[] = [];
  let total = 0;
  let from = start;
  for (const [silent, ends] of [...quiet, [end, end]]) {
    if (ends < from) continue;
    const seconds = Math.min(silent, end) - from;
    if (seconds > 0) spoken.push({ from, seconds, before: total });
    total += Math.max(0, seconds);
    from = ends;
    if (ends >= end) break;
  }
  if (!total) return spread(start, end, words);
  const at = (time: number, isEnd: boolean) => {
    const { from, before } =
      spoken.find(({ seconds, before }) =>
        isEnd
          ? time <= before + seconds + TINY
          : time < before + seconds - TINY,
      ) ?? spoken[spoken.length - 1];
    return from + time - before;
  };
  return spread(0, total, words).map(([first, last]) => [
    at(first, false),
    at(last, true),
  ]);
}

/** What was heard for each word of a caption, or null if nobody knows. */
export function spokenWords(
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end" | "speaker">,
  written: readonly string[],
): Word[] | null {
  const said = followCaption(project, cue, written);
  return (
    said?.flatMap(({ heard, written }) => {
      if (heard.length === 1 && written.length === 1) return heard;
      const text = heard.map((word) => word.text).join(" ");
      const { start } = heard[0];
      const { end } = heard[heard.length - 1];
      return spread(start, end, written).map(([start, end]) => ({
        ...heard[0],
        text,
        start,
        end,
      }));
    }) ?? null
  );
}

/**
 * Exact seconds for each word of a caption, or null where they can only be
 * estimated.
 */
export const wordTimes = (
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end" | "speaker">,
  written: readonly string[],
): Array<[number, number]> | null =>
  spokenWords(project, cue, written)?.map(({ start, end }) => [start, end]) ??
  null;

/** An even split of the caption, used whenever exact timing is unavailable. */
export function estimatedWordTimes(
  cue: Pick<Cue, "start" | "end">,
  count: number,
): Array<[number, number]> {
  const step = (cue.end - cue.start) / Math.max(1, count);
  return Array.from({ length: count }, (_, i) => [
    cue.start + step * i,
    cue.start + step * (i + 1),
  ]);
}

export function activeWordIndex(
  time: number,
  cue: Pick<Cue, "start" | "end">,
  count: number,
  timings: Array<[number, number]> | null,
): number {
  if (timings) {
    let index = 0;
    for (let i = 0; i < timings.length; i++)
      if (timings[i][0] <= time + 0.01) index = i;
    return index;
  }
  return Math.max(
    0,
    Math.min(
      count - 1,
      Math.floor(((time - cue.start) / (cue.end - cue.start)) * count),
    ),
  );
}
