import { spread, wordTimes } from "./caption-words";
import { normalizeToken } from "./emphasis";
import type { Reading } from "./follow-script";
import { wordsOf } from "./sentences";
import type { Cue, Project, Word } from "./types";

/**
 * Writes something else into captions than what was heard, wherever somebody
 * knows better: the script that was read, or a list of names. Captions and
 * words keep their times, and nothing is added that nobody said.
 */

export type Captions = { cues: Cue[]; words?: Word[] };
/**
 * Something that was heard in one way and is written in another, where it is
 * said for the first time.
 */
export type Difference<R extends Reading = Reading> = R & {
  key: string;
  /** How many times it is said. */
  count: number;
  start: number;
  end: number;
  /** What is said around it. */
  before: string;
  after: string;
};
/** For some differences, whether to write them in the other way. */
export type Decided = ReadonlyMap<string, boolean>;

type Times = [start: number, end: number][];
/** A caption, a word, or whatever else a speech model gives back. */
type Piece = {
  start: number;
  end: number;
  text: string;
  speaker?: number;
  keywords?: string[];
};

export const keyOf = ({ said, written }: Reading) =>
  `${said} → ${written}`.toLowerCase();
/**
 * Whether to correct something. Unless somebody has decided about it, that is
 * so if it is the same word in at least one of its places.
 */
export function decide(
  readings: readonly Reading[],
  decided?: Decided,
): (reading: Reading) => boolean {
  const same = new Set(readings.filter(({ same }) => same).map(keyOf));
  return (reading) => {
    const key = keyOf(reading);
    return decided?.get(key) ?? same.has(key);
  };
}

/** The words of a text, each with the space or the line break before it. */
function spaced(text: string): { text: string; gap: string }[] {
  let end = 0;
  return wordsOf(text).map((word) => {
    const before = end;
    const [start] = word.split(" ").map((part) => {
      const at = text.indexOf(part, end);
      end = at + part.length;
      return at;
    });
    return { text: word, gap: text.slice(before, start) };
  });
}

/**
 * Writes what was found into captions or words. When some of them become one
 * word, the first one gets it, along with the time in which it is said.
 */
export function rewrite<T extends Piece>(
  pieces: readonly T[],
  timesOf: (piece: T, words: string[]) => Times,
  readings: readonly Reading[],
  corrects: (reading: Reading) => boolean,
): T[] {
  const words = pieces.flatMap((piece, at) => {
    const own = spaced(piece.text);
    const times = timesOf(
      piece,
      own.map(({ text }) => text),
    );
    return own.map((word, place) => {
      const [start, end] = times[place];
      return { ...word, at, start, end };
    });
  });
  /** What became of words that somebody wanted to stress. */
  const renamed = new Map<string, string>();
  const changed = new Set<number>();
  /** Where captions end now that have a word of the next one. */
  const ends = new Map<number, number>();
  for (const { from, to, ...reading } of readings) {
    const said = words.slice(from, to);
    const [first, last] = [said[0], said[said.length - 1]];
    const { speaker } = pieces[first.at];
    // Two people never say one word together.
    if (said.some(({ at }) => pieces[at].speaker !== speaker)) continue;
    const word = corrects({ from, to, ...reading })
      ? reading.written
      : reading.said;
    const text = reading.opening + word + reading.closing;
    if (text === said.map(({ text }) => text).join(" ")) continue;
    const [longest] = wordsOf(word).sort((a, b) => b.length - a.length);
    for (const { at, text } of said) {
      renamed.set(normalizeToken(text), normalizeToken(longest));
      changed.add(at);
    }
    if (last.at !== first.at) ends.set(first.at, last.end);
    first.text = text;
    for (const gone of said.slice(1)) {
      gone.text = "";
      // A line goes on to begin where its first word has gone.
      if (gone.gap.includes("\n") && words[to]?.at === gone.at)
        words[to].gap = gone.gap;
    }
  }
  const own = pieces.map((): typeof words => []);
  for (const word of words) own[word.at].push(word);
  return pieces.flatMap((piece, at): T[] => {
    if (!changed.has(at)) return [piece];
    const left = own[at].filter(({ text }) => text);
    if (!left.length) return [];
    const text = left
      .map(({ text, gap }, place) => (place ? gap + text : text))
      .join("");
    const present = new Set(wordsOf(text).map(normalizeToken));
    const keywords = piece.keywords
      ?.map((word) => (present.has(word) ? word : (renamed.get(word) ?? "")))
      .filter((word, place, all) => all.indexOf(word) === place)
      .filter((word) => present.has(word));
    return [
      {
        ...piece,
        text,
        start: own[at][0].text ? piece.start : left[0].start,
        end: ends.get(at) ?? piece.end,
        ...(keywords && { keywords }),
      },
    ];
  });
}

/** One word per word, also where one was heard and there are two. */
const separate = (word: Word): Word[] => {
  const texts = wordsOf(word.text);
  return texts.length < 2
    ? [word]
    : spread(word.start, word.end, texts).map(([start, end], at) => ({
        ...word,
        text: texts[at],
        start,
        end,
      }));
};

export const rewriteWords = (
  words: readonly Word[],
  readings: readonly Reading[],
  corrects: (reading: Reading) => boolean,
) =>
  rewrite(
    words,
    ({ start, end }, texts) => spread(start, end, texts),
    readings,
    corrects,
  ).flatMap(separate);

/** Looks for something in captions, and in their words if these are others. */
export function finderOf<R extends Reading>(
  find: (texts: readonly string[]) => R[],
) {
  let known: { texts: string[]; readings: R[] } | undefined;
  return (pieces: readonly Pick<Piece, "text">[]) => {
    const texts = pieces.flatMap(({ text }) => wordsOf(text));
    const isKnown =
      known?.texts.length === texts.length &&
      known.texts.every((text, at) => text === texts[at]);
    if (!known || !isKnown) known = { texts, readings: find(texts) };
    return known;
  };
}

/** How many words to show on both sides of a difference. */
const AROUND = 3;

/** What could be written in another way, before any of it is changed. */
export type Comparison<R extends Reading = Reading> = {
  differences: Difference<R>[];
  readings: readonly R[];
  /** All words of the captions, in the order in which they are said. */
  texts: readonly string[];
  correct: (decided?: Decided) => Captions;
};
export function compare<R extends Reading>(
  project: Pick<Project, "cues" | "words">,
  find: (texts: readonly string[]) => R[],
  /** Whether it is worth to be listed, or only about signs. */
  isListed: (reading: R) => boolean = () => true,
): Comparison<R> {
  const findIn = finderOf(find);
  const cues = [...project.cues].sort((a, b) => a.start - b.start);
  const timesOf = (cue: Cue, texts: string[]) =>
    wordTimes(project, cue, texts) ?? spread(cue.start, cue.end, texts);
  const { texts, readings } = findIn(cues);
  const times = cues.flatMap((cue) => timesOf(cue, wordsOf(cue.text)));
  const between = (from: number, to: number) =>
    texts.slice(Math.max(0, from), to).join(" ");
  const differences = new Map<string, Difference<R>>();
  const isSame = decide(readings);
  for (const reading of readings.filter(isListed)) {
    const { from, to } = reading;
    const key = keyOf(reading);
    const known = differences.get(key);
    if (known) known.count++;
    else
      differences.set(key, {
        ...reading,
        key,
        same: isSame(reading),
        count: 1,
        start: times[from][0],
        end: times[to - 1][1],
        before: between(from - AROUND, from),
        after: between(to, to + AROUND),
      });
  }
  return {
    differences: [...differences.values()],
    readings,
    texts,
    correct(decided) {
      const corrects = decide(readings, decided);
      const { words } = project;
      // Words can still have mistakes that somebody has corrected in captions.
      const inWords = words ? findIn(words).readings : [];
      const settled = new Map(
        readings.map((reading) => [keyOf(reading), corrects(reading)]),
      );
      return {
        cues: rewrite(cues, timesOf, readings, corrects),
        ...(words && {
          words: rewriteWords(words, inWords, decide(inWords, settled)),
        }),
      };
    },
  };
}
