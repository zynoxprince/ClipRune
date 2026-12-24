import type { Idiom } from "./idiom";
import { openingAppeal, shorten } from "./local-suggestions";
import {
  bareWord,
  countWords,
  isPunctuated,
  spokenSentences,
  wordsOf,
} from "./sentences";
import type { Cue } from "./types";
import type { Vocabulary } from "./vocabulary";
import { hasUnspacedWords } from "./word-likeness";
import { piecesOf } from "./word-pieces";

/**
 * Titles for the chapters of a video, only from what is said in it: a question
 * that opens a chapter, what somebody says that they will talk about, or what
 * is said again and again there and hardly anywhere else.
 */

/** Until then, somebody has said what a chapter is about, or asked for it. */
const OPENING_SECONDS = 45;
/** Whoever announces something right away surely means the chapter. */
const FIRST_SECONDS = 20;
/** Longer titles are cut off in most lists of chapters. */
const EASY_LENGTH = 50;
const LONGEST_TITLE = 70;

const ASKS = /[?？؟]["'”’»)\]]*\s*$/u;
/** What is said after one of these has nothing to do with the word before. */
const PAUSED = /[,;:.!?…–—)\]»”"。！？、؟।॥،؛]$/u;
/** Signs that a title does not need. */
const AROUND = /^[^\p{L}\p{N}¿¡]+|[.,;:…。।۔\s]+$/gu;
/** Where every sign is a syllable or more, two of them can say a lot. */
const DENSE = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hangul}]/u;
const CASED = /[\p{Lu}\p{Ll}]/u;

const lengthOf = (text: string) => Array.from(text).length;

type Word = {
  text: string;
  /** Without an article that is attached to it: "l'Europe" is Europe. */
  name: string;
  /** The same for all forms of it. */
  key: string;
  /** Whether a space is before it. */
  isApart: boolean;
  /** Glue between words that say something. */
  isSmall: boolean;
  says: boolean;
  /** Whether somebody pauses after it. */
  isLast: boolean;
};

function wordsIn(text: string, idiom: Idiom): Word[] {
  const pieces = piecesOf(text, idiom.languages[0]).filter(
    ({ text }, at, all) => !idiom.isFiller(text, all[at - 1]?.text),
  );
  return pieces.map(({ text, isApart }) => {
    const name = idiom.nameOf(text);
    // Without a list of small words, only long ones are sure to be none.
    const shortest = DENSE.test(name)
      ? 2
      : idiom.isKnown || !CASED.test(name)
        ? 3
        : 4;
    const bare = bareWord(text);
    return {
      text: bare,
      name: bare.endsWith(name) ? name : bare,
      key: idiom.stem(name.toLowerCase()),
      isApart,
      isSmall: idiom.isSmall(name),
      says:
        /\p{L}/u.test(name) &&
        (lengthOf(name) >= shortest || /^\p{Lu}{2}$/u.test(name)) &&
        !(hasUnspacedWords(name) && /^\p{Script=Hiragana}+$/u.test(name)) &&
        !idiom.saysNothing(name) &&
        !idiom.hasNumber(name),
      isLast: PAUSED.test(text),
    };
  });
}

/** A word that says something, or a few in a row, like "quality of life". */
type Term = {
  key: string;
  text: string;
  /** Those of its words that say something. */
  keys: readonly string[];
  /** Whether its first word has no other one next to it that it belongs to. */
  isAlone: boolean;
};
const LONGEST_TERM = 4;
const SMALL_WORDS = 2;

function termsIn(words: readonly Word[]): Term[] {
  const joins = (before?: Word, after?: Word) =>
    !!before && !!after && !before.isLast && !before.isSmall && !after.isSmall;
  return words.flatMap((word, first) => {
    if (!word.says) return [];
    const isAlone =
      !joins(words[first - 1], word) && !joins(word, words[first + 1]);
    const terms: Term[] = [];
    const keys: string[] = [];
    let [key, text, small] = ["", "", 0];
    for (const next of words.slice(first, first + LONGEST_TERM)) {
      key += `${key && " "}${next.key}`;
      text += text ? `${next.isApart ? " " : ""}${next.text}` : next.name;
      if (next.says) {
        keys.push(next.key);
        terms.push({ key, text, keys: [...keys], isAlone });
      } else if (!next.isSmall || ++small > SMALL_WORDS) break;
      if (next.isLast) break;
    }
    return terms;
  });
}

/** Something that a chapter is about. */
type Theme = Pick<Term, "key" | "keys" | "text"> & {
  value: number;
  /** From 0 to 1. */
  sure: number;
};
type About = {
  /** What is said more here than everywhere else, best first. */
  themes: Theme[];
  /** How often each word is said. */
  counts: ReadonlyMap<string, number>;
};

/** What each of the chapters is about. */
function themesOf(
  chapters: readonly (readonly string[])[],
  { capitals, idiom, topicOf }: Vocabulary,
): About[] {
  type Heard = Term & {
    count: number;
    alone: number;
    /** How it was said, with how often. */
    texts: Map<string, number>;
  };
  const everywhere = new Map<string, number>();
  let all = 0;
  const heard = chapters.map((sentences) => {
    const terms = new Map<string, Heard>();
    let words = 0;
    for (const sentence of sentences)
      for (const term of termsIn(wordsIn(sentence, idiom))) {
        const known: Heard = terms.get(term.key) ?? {
          ...term,
          count: 0,
          alone: 0,
          texts: new Map(),
        };
        terms.set(term.key, known);
        known.count++;
        if (term.isAlone) known.alone++;
        known.texts.set(term.text, (known.texts.get(term.text) ?? 0) + 1);
        everywhere.set(term.key, (everywhere.get(term.key) ?? 0) + 1);
        if (term.keys.length === 1) words++;
      }
    all += words;
    return { terms, words };
  });

  return heard.map(({ terms, words }) => {
    /** How something is written, if a chapter can be about it. */
    const nameOf = ({ alone, count, keys, texts }: Heard) => {
      const [[text]] = [...texts].sort((a, b) => b[1] - a[1]);
      if (!idiom.isKnown) return count > 2 ? text : undefined;
      const topics = keys.map((key) =>
        topicOf(key, terms.get(key)?.count ?? count),
      );
      const [first] = topics;
      if (!first || !topics.every(Boolean)) return;
      if (topics.length > 1) {
        // Nobody says "the commit" before "crimes", but "the minimum wage".
        if (!first.isName && !first.named) return;
        return capitals === "nothing" ? text.toLowerCase() : text;
      }
      if (first.isName) return first.text;
      // "Fiscal" is never said without anything that is fiscal, and hardly any
      // word that sounds like "divided" is the name of a thing.
      const isNoThing = idiom.isNoThing(text, { isNamed: true, count: 1 });
      const isNamed = first.named >= (isNoThing ? 0.5 : 0.2);
      return isNamed && alone > count * 0.35 ? first.text : undefined;
    };
    // The more is said, the more of it is said again by chance.
    const much = Math.max(4, 0.6 * Math.sqrt(words));
    const themes = [...terms.values()]
      .flatMap((term): Theme[] => {
        const { count, key, keys } = term;
        const text = count > 1 && nameOf(term);
        if (!text) return [];
        const usual = (everywhere.get(key)! * words) / all;
        // "Minimum wage" tells more than "wage" does.
        const value =
          count * (0.2 + Math.log(count / usual)) * (0.4 + 0.6 * keys.length);
        const sure = Math.min(1, value / much) * Math.min(1, count / 3);
        return [{ key, keys, text, value, sure }];
      })
      .sort((a, b) => b.value - a.value);
    const counts = new Map(
      Array.from(terms, ([key, { count }]) => [key, count] as const),
    );
    return { themes, counts };
  });
}

type Candidate = { title: string; value: number };

/** A long question without what leads up to it. */
function inShort(question: string, { announces }: Idiom): string {
  if (lengthOf(question) <= EASY_LENGTH) return question;
  const ends = Array.from(
    question.matchAll(/[,;:–—،؛]\s+/gu),
    ({ index, 0: sign }) => question.slice(index + sign.length),
  );
  const isWhole = (end: string) => {
    const [first, second = ""] = wordsOf(end);
    // "…to be a, a teacher if you had continued?" goes on there.
    return countWords(end) > 4 && !announces?.(second, first);
  };
  return (
    ends.find((end) => lengthOf(end) <= LONGEST_TITLE && isWhole(end)) ??
    question
  );
}

/** What the beginning of a chapter offers as its title. */
function saidFirst(
  lines: readonly Cue[],
  { themes, counts }: About,
  { idiom }: Vocabulary,
  hasSentences: boolean,
): Candidate[] {
  const { value: best = 1, sure = 0 } = themes[0] ?? {};
  const worth = new Map(themes.map(({ key, value }) => [key, value / best]));
  /** From 0 to 1: how much of a text is what the chapter is about. */
  const fit = (words: readonly Word[]) =>
    Math.min(
      1,
      termsIn(words).reduce((sum, { key }) => sum + (worth.get(key) ?? 0), 0),
    );
  const tooLong = (text: string) =>
    Math.max(0, lengthOf(text) - EASY_LENGTH) * 0.01 +
    // Nobody likes a title that stops in the middle.
    (lengthOf(text) > LONGEST_TITLE ? 0.4 : 0);

  const announced = (text: string, after: number): Candidate[] => {
    const topic = idiom.topicOf(text);
    if (!topic || idiom.changesTopic(topic)) return [];
    // Without any signs, only the next clause tells where a topic ends.
    const [end] = hasSentences ? [] : idiom.clausesOf(topic);
    const title = topic.slice(0, end).trim();
    const words = wordsIn(title, idiom).filter(({ says }) => says);
    if (!words.length) return [];
    // Somebody may have said so and then talked about something else.
    const isSaidAgain = words.some(({ key }) => (counts.get(key) ?? 0) > 1);
    const value =
      (after < FIRST_SECONDS ? 1.3 : 0.9) +
      0.3 * fit(words) -
      (isSaidAgain ? 0 : 0.4 * sure) -
      tooLong(title);
    return [{ title, value }];
  };
  const spoken = (text: string, isAnswered: boolean): Candidate[] => {
    if (!hasSentences) return [];
    const asks = ASKS.test(text);
    const point = idiom.tidy(text);
    const title = (asks ? inShort(point, idiom) : point).replace(AROUND, "");
    const words = wordsIn(title, idiom);
    const keys = words.flatMap(({ says, key }) => (says ? [key] : []));
    const isStep = !asks && !!idiom.stepIn(text);
    // "Step two, water" says enough.
    if (words.length < (isStep ? 3 : 4) || idiom.isSmallTalk(title)) return [];
    // "What does a normal day look like for you?" says enough, too, although
    // none of its words does on its own.
    const isClear = words.filter(({ isSmall }) => !isSmall).length > 2;
    if (!keys.length && !(asks && isClear)) return [];
    // "Next question" is no title, though what is asked then can be one.
    if (!asks && idiom.changesTopic(text)) return [];
    const appeal =
      0.1 * Math.min(3, new Set(keys).size) +
      0.1 * openingAppeal(text, idiom).value -
      tooLong(title) -
      // "How do you see it?" can be asked about anything.
      (words[words.length - 1].isSmall ? 0.3 : 0);
    const value = asks
      ? Math.min(1.2, 0.5 + 0.5 * fit(words) + appeal + (isAnswered ? 0.3 : 0))
      : 0.2 + 0.3 * fit(words) + appeal + (isStep ? 0.8 : 0);
    return [{ title, value }];
  };

  return lines.flatMap((line, index) => {
    const after = line.start - lines[0].start;
    if (after > OPENING_SECONDS) return [];
    const { speaker } = lines[index + 1] ?? line;
    const isAnswered = speaker !== line.speaker;
    return spokenSentences(line.text).flatMap((text) => [
      ...announced(text, after),
      ...spoken(text, isAnswered),
    ]);
  });
}

/** One or two things that are talked about all the time. */
function saidAgain({ themes }: About, { idiom }: Vocabulary): Candidate[] {
  const [first] = themes;
  if (!first) return [];
  // "Guns" are nothing new after "gun".
  const isNew = (key: string) =>
    first.keys.every((one) => !one.startsWith(key) && !key.startsWith(one));
  const second = themes.find(
    ({ keys, text, value }) =>
      value > first.value * 0.5 &&
      keys.length + first.keys.length <= LONGEST_TERM &&
      lengthOf(first.text + text) < EASY_LENGTH - 10 &&
      keys.every(isNew),
  );
  const things = second ? [first.text, second.text] : [first.text];
  const [language = "en"] = idiom.languages;
  // Hindi can be written with Latin letters, and so is its "and" then.
  const letters = /\p{Script=Latin}/u.test(first.text) ? "-Latn" : "";
  const list = new Intl.ListFormat(
    `${language}${language === "hi" ? letters : ""}`,
    { type: idiom.isKnown ? "conjunction" : "unit" },
  );
  return [{ title: list.format(things), value: first.sure }];
}

/** The first thing that is more than "Right" or "Okay, so". */
function anything(sentences: readonly string[], idiom: Idiom): Candidate {
  const points = sentences.map((text) => idiom.tidy(text));
  const title = points.find((text) => wordsIn(text, idiom).length > 3);
  return { title: title ?? points[0] ?? "", value: 0 };
}

/**
 * The best title for each chapter of a video. The value tells how good it is:
 * from 1 on it surely says what the chapter is about, and around 0 it is only
 * something that was said there.
 */
export function titlesFor(
  chapters: readonly (readonly Cue[])[],
  vocabulary: Vocabulary,
): Candidate[] {
  const { idiom } = vocabulary;
  const hasSentences = isPunctuated(chapters.flat());
  const sentences = chapters.map((lines) =>
    lines.flatMap(({ text }) => spokenSentences(text)),
  );
  return themesOf(sentences, vocabulary).map((about, index) => {
    const { title, value } = [
      ...saidFirst(chapters[index], about, vocabulary, hasSentences),
      ...saidAgain(about, vocabulary),
      anything(sentences[index], idiom),
    ].reduce((best, next) => (next.value > best.value ? next : best));
    const short = shorten(title.replace(AROUND, ""), LONGEST_TITLE, idiom);
    return {
      title: short.replace(/^[¿¡]*\p{Ll}/u, (begin) => begin.toUpperCase()),
      value,
    };
  });
}
