import { wordTimes } from "./caption-words";
import { normalizeToken } from "./emphasis";
import { isCorrection, readAlong, type Reading } from "./follow-script";
import { wordsOf } from "./sentences";
import { speechChunksToCues, type SpeechChunk } from "./transcript";
import type { Cue, Project, Word } from "./types";

/** Something that was heard in one way, and is written in another. */
export type Difference = {
  key: string;
  said: string;
  written: string;
  /** These are the same words, so they are written as in the script. */
  same: boolean;
  count: number;
  /** The moment when it is said for the first time, and what is around it. */
  start: number;
  end: number;
  before: string;
  after: string;
};
/** For some differences, whether to use the words of the script. */
export type Decided = ReadonlyMap<string, boolean>;
export type Captions = { cues: Cue[]; words?: Word[] };

type Times = [start: number, end: number][];
/** A caption, a word, or whatever else a speech model gives back. */
type Piece = {
  start: number;
  end: number;
  text: string;
  speaker?: number;
  keywords?: string[];
};

const keyOf = ({ said, written }: Reading) =>
  `${said} → ${written}`.toLowerCase();

/** Shares a time among words, as long ones take longer than short ones. */
function spread(start: number, end: number, words: readonly string[]): Times {
  const total = words.reduce((sum, { length }) => sum + length, 0);
  let before = 0;
  return words.map(({ length }) => {
    const from = start + ((end - start) * before) / total;
    before += length;
    return [from, start + ((end - start) * before) / total];
  });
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
 * Writes what was read into captions or words. When some of them become one
 * word, the first one gets it, along with the time in which it is said.
 */
function rewrite<T extends Piece>(
  pieces: readonly T[],
  timesOf: (piece: T, words: string[]) => Times,
  readings: readonly Reading[],
  usesScript: (reading: Reading) => boolean,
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
    const word = usesScript({ from, to, ...reading })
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

const textsOf = (pieces: readonly Pick<Piece, "text">[]) =>
  pieces.flatMap(({ text }) => wordsOf(text));
/** What was read, for words that are known already or for others. */
function readingsOf(script: string) {
  let known: { texts: string[]; readings: Reading[] } | undefined;
  return (pieces: readonly Pick<Piece, "text">[]) => {
    const texts = textsOf(pieces);
    const isKnown =
      known?.texts.length === texts.length &&
      known.texts.every((text, at) => text === texts[at]);
    if (!known || !isKnown)
      known = { texts, readings: readAlong(texts, script) };
    return known.readings;
  };
}
const followWords = (
  words: readonly Word[],
  readings: readonly Reading[],
  usesScript: (reading: Reading) => boolean,
) =>
  rewrite(
    words,
    ({ start, end }, texts) => spread(start, end, texts),
    readings,
    usesScript,
  ).flatMap(separate);

/** How many words to show on both sides of a difference. */
const AROUND = 3;

/** What a script says about captions, before any of them is changed. */
export type Comparison = {
  differences: Difference[];
  /** Words that only get other signs around them, or a capital letter. */
  signs: number;
  /** How much of what is said follows the script, from 0 to 1. */
  share: number;
  /**
   * The captions as they are written in the script. They keep their times,
   * and nothing is added that nobody said.
   */
  correct: (decided?: Decided) => Captions;
};

/** Looks for what somebody read from a script, wherever that is. */
export function compareWithScript(
  project: Pick<Project, "cues" | "words">,
  script: string,
): Comparison {
  const readingsIn = readingsOf(script);
  const cues = [...project.cues].sort((a, b) => a.start - b.start);
  const timesOf = (cue: Cue, texts: string[]) =>
    wordTimes(project, cue, texts.length) ?? spread(cue.start, cue.end, texts);
  const readings = readingsIn(cues);
  const texts = textsOf(cues);
  const times = cues.flatMap((cue) => timesOf(cue, wordsOf(cue.text)));
  const between = (from: number, to: number) =>
    texts.slice(Math.max(0, from), to).join(" ");
  const differences = new Map<string, Difference>();
  let [followed, signs] = [0, 0];
  for (const reading of readings) {
    const { from, to, opening, said, written, closing, same } = reading;
    if (same) followed += to - from;
    const corrects = isCorrection(reading);
    if (!corrects || !same)
      signs += Number(opening + said + closing !== between(from, to));
    if (!corrects) continue;
    const key = keyOf(reading);
    const known = differences.get(key);
    if (known) known.count++;
    else
      differences.set(key, {
        key,
        said,
        written,
        same,
        count: 1,
        start: times[from][0],
        end: times[to - 1][1],
        before: between(from - AROUND, from),
        after: between(to, to + AROUND),
      });
  }
  return {
    differences: [...differences.values()],
    signs,
    share: texts.length ? followed / texts.length : 0,
    correct(decided = new Map()) {
      const usesScript = (reading: Reading) =>
        decided.get(keyOf(reading)) ?? reading.same;
      const { words } = project;
      return {
        cues: rewrite(cues, timesOf, readings, usesScript),
        ...(words && {
          words: followWords(words, readingsIn(words), usesScript),
        }),
      };
    },
  };
}

/**
 * New captions for what a speech model has just heard. The script also tells
 * where sentences end, which is where captions end.
 */
export function captionsFromScript(
  heard: { chunks: readonly SpeechChunk[]; words?: readonly Word[] },
  script: string,
  duration: number,
):
  | (Captions & { /** How many words were misheard. */ corrected: number })
  | null {
  const readingsIn = readingsOf(script);
  const usesScript = ({ same }: Reading) => same;
  const pieces = heard.chunks.map((chunk, at) => {
    const start = chunk.timestamp[0] ?? heard.chunks[at - 1]?.timestamp[1] ?? 0;
    const end =
      chunk.timestamp[1] ?? heard.chunks[at + 1]?.timestamp[0] ?? duration;
    return { ...chunk, start, end: Math.max(start, end) };
  });
  const readings = readingsIn(pieces);
  if (!readings.some(({ same }) => same)) return null;
  const chunks = rewrite(
    pieces,
    ({ start, end }, texts) => spread(start, end, texts),
    readings,
    usesScript,
  ).map(({ text, speaker, start, end }): SpeechChunk => ({
    text,
    ...(speaker !== undefined && { speaker }),
    timestamp: [start, end],
  }));
  return {
    cues: speechChunksToCues(chunks, duration),
    ...(heard.words && {
      words: followWords(heard.words, readingsIn(heard.words), usesScript),
    }),
    corrected: readings.filter(
      (reading) => reading.same && isCorrection(reading),
    ).length,
  };
}
