import { datesIn } from "./calendar";
import { hesitationsIn, type Hesitates } from "./hesitations";
import { de } from "./idioms/de";
import { en } from "./idioms/en";
import { es } from "./idioms/es";
import { fr } from "./idioms/fr";
import { hi } from "./idioms/hi";
import { it } from "./idioms/it";
import { nl } from "./idioms/nl";
import { pt } from "./idioms/pt";
import { bareWord, wordsOf } from "./sentences";
import {
  folded,
  GUESS,
  languagesIn,
  listed,
  type Language,
  type Said,
} from "./spoken-language";

/**
 * How people talk in a language: what they say before they get to the point,
 * how they greet, which words are strong, and which ones say nothing. Found
 * clips, titles, hashtags and highlighted words go by it.
 */

/**
 * What is known about one language. Lists of words have spaces in between.
 * Phrases have commas, and "(a |b')c" stands for both "a c" and "b'c". "*"
 * stands for any ending. Capitals do not matter in either of them, and accents
 * only in words of one or two letters: "él" is not "el".
 */
export type Phrases = {
  /** Everyday words that say little on their own. */
  small: string;
  /** Words that name no topic, though they are not mere glue either. */
  vague: string;
  /**
   * The same for all words of a kind, such as verbs with their endings. Names
   * are none of them, whatever they end with.
   */
  noTopics?: readonly RegExp[];
  /** Words that tend to carry the punch of a short sentence. */
  strong: string;
  /** An emoji before the words that it fits. */
  emoji: string;
  /** Endings that a word can have besides, and what is there without them. */
  forms?: readonly [ending: RegExp, instead: string][];
  /** What people say before they get to the point. */
  leadIns: string;
  /** The same, if they pause after it. */
  pausedLeadIns: string;
  /** How somebody begins who has something to say. */
  openings: string;
  /** Openings that point at something said before. */
  dangling: string;
  /** What announces what a story was good for. */
  takeaways: string;
  /** Pleasantries and housekeeping that no stranger scrolls back for. */
  smallTalk: string;
  /** What people say when they come to something else. */
  turns: string;
  /** How they count what they have to say: "the second reason", "step two". */
  steps: string;
  /** The same with the topic itself, which "_" stands for. */
  about: string;
  numbers: string;
  you: string;
  /** Where a long sentence can stop and still read as a whole. */
  clauses: string;
  /** After one of these, a thing is named. */
  articles?: string;
  /** After these as well, though not in every language with articles. */
  beforeThings?: string;
  /** Before one of these, a thing was named. */
  afterThings?: string;
  /** What is written as a part of a word, but is another one: "Anna's". */
  attached?: RegExp;
  /** "Customers" and "customer" are the same word without these, roughly. */
  endings: RegExp;
  /** Up to this many letters, a word is too short to lose its ending. */
  long?: number;
  /** Endings of words that are a thing only if they are said again. */
  noThings?: RegExp;
  /** Endings of words that are none, unless one is named there. */
  verbs?: RegExp;
  /** Endings of forms that nobody would write on their own. */
  inflected?: RegExp;
  /** What to write instead, where that is known. */
  singular?: readonly [ending: RegExp, instead: string][];
  /** What is the same in all the ways to write an everyday word. */
  sound?: (word: string) => string;
  /** The same for words that say more, and must not be taken for another. */
  spelling?: (word: string) => string;
};

export const PHRASES: Partial<Record<Language, Phrases>> = {
  de,
  en,
  es,
  fr,
  hi,
  it,
  nl,
  pt,
};

const nameOfLanguage = new Intl.DisplayNames(["en"], { type: "language" });
/** All of these languages, in words. */
export const knownLanguages = () =>
  new Intl.ListFormat("en").format(
    Object.keys(PHRASES)
      .map((language) => nameOfLanguage.of(language) ?? language)
      .sort(),
  );

/** Signs at which somebody pauses. */
const PAUSES = ",.…!?;:—–।॥؟،؛。！？、，";
/** A word, what follows an apostrophe in it, or signs for a pause. */
const PIECE = new RegExp(
  `(?<=[\\p{L}\\p{M}])'[\\p{L}\\p{M}]+|[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N}]*|[${PAUSES}]+`,
  "gu",
);
/** The same in a phrase, where a star stands for any ending. */
const PIECE_OR_ANY = new RegExp(`${PIECE.source}|\\*`, "gu");
/** Signs that belong to what comes after them. */
const OPENS = "[¿¡«“„‘\"'(]*";
const [OPENED, OPENING] = [`^${OPENS}`, `${OPENS}$`].map(
  (signs) => new RegExp(signs, "u"),
);
const CLOSED = /[?!»”")]/u;
const QUOTES = /[«»“”„"]|(?<![\p{L}\p{M}\p{N}])['‘’]/gu;
const EMOJI = /\p{Extended_Pictographic}/u;
const NUMBER = /^\p{Nd}[\p{Nd}.,]*$/u;
const LONG = 4;

/** What is said, word by word, in a form that phrases can be compared with. */
type Line = {
  text: string;
  /** Where the words of it are in the original. */
  places: Map<number, number>;
};

/** A word to compare. Without its accent, a short one would be another. */
const plainWord = (word: string) =>
  word.length > 2 ? folded(word) : word.toLowerCase().replace("’", "'");

/** The signs that still belong to a text when its beginning is left out. */
function signsOf(beginning: string) {
  const [[opened], [opening]] = [OPENED, OPENING].map((signs) =>
    beginning.match(signs)!,
  );
  const isClosed = CLOSED.test(beginning.slice(opened.length));
  return (isClosed ? "" : opened) + opening;
}

/** Finds what belongs to a word, where "*" stands for any ending. */
function finder<T>(entries: readonly (readonly [word: string, about: T])[]) {
  const [whole, begun] = [new Map<string, T>(), new Map<string, T>()];
  for (const [entry, about] of entries) {
    const word = entry.replace("*", "");
    const some = word === entry ? whole : begun;
    if (!some.has(word)) some.set(word, about);
  }
  return (word: string): T | undefined => {
    if (whole.has(word)) return whole.get(word);
    for (let end = begun.size && word.length; end > 1; end--) {
      const about = begun.get(word.slice(0, end));
      if (about !== undefined) return about;
    }
  };
}

/** The words of a topic. No pause is within them. */
const TOPIC = `(?:[^ ${PAUSES}]+ )+`;

/** A phrase for each of the alternatives that one has. */
function alternatives(phrase: string): string[] {
  const [group, choices] = phrase.match(/\(([^()]*)\)/u) ?? [];
  if (!group) return [phrase];
  return choices
    .split("|")
    .flatMap((choice) => alternatives(phrase.replace(group, choice)));
}
/** Every phrase of a list. */
export const phrasesIn = (list: string): string[] => [
  ...new Set(
    list
      .split(",")
      .flatMap(alternatives)
      .map((phrase) => phrase.trim().replace(/\s+/gu, " "))
      .filter(Boolean),
  ),
];

/** What is known about one language, ready to be asked. */
function compile(language: Language, phrases: Phrases) {
  const { sound, spelling = sound, long = LONG } = phrases;
  const [keyOf, exactly] = [sound, spelling].map((same) => {
    const keys = new Map<string, string>();
    return (word: string) => {
      let key = keys.get(word);
      if (key === undefined) {
        const plain = plainWord(word);
        key = same?.(plain) || plain;
        keys.set(word, key);
      }
      return key;
    };
  });
  let last: Line & { of?: string } = { text: " ", places: new Map() };
  const lineOf = (text: string): Line => {
    // Most texts are asked several things about in a row.
    if (last.of === text) return last;
    const places = new Map<number, number>();
    let line = " ";
    const said = text.replaceAll("’", "'");
    for (const { 0: piece, index } of said.matchAll(PIECE)) {
      places.set(line.length, index);
      line += `${keyOf(piece)} `;
    }
    last = { of: text, text: line, places };
    return last;
  };
  const patternOf = (phrase: string) =>
    Array.from(phrase.matchAll(PIECE_OR_ANY), ([piece]) =>
      piece === "*" ? "[^ ]*" : ` ${keyOf(piece)}`,
    )
      .join("")
      .slice(1);
  // "Und dann" is more than "und", which would be found first otherwise.
  const longestFirst = (patterns: string[]) =>
    patterns.sort((a, b) => b.length - a.length).join("|");
  const source = (list: string) => longestFirst(phrasesIn(list).map(patternOf));
  const matcher = (some: string, before = "") => {
    const pattern = source(some);
    return pattern && new RegExp(`${before} (?:${pattern}) `, "u");
  };
  /** What is announced comes at the end, in the middle, or first. */
  const about = phrasesIn(phrases.about).map((phrase) => {
    const [before, after] = phrase.split("_").map(patternOf);
    if (!after) return `${before} (${TOPIC})`;
    return `${before && `${before} `}(${TOPIC}?)${after} `;
  });
  const emoji: [words: string, emoji: string][] = [];
  for (const entry of listed(phrases.emoji))
    if (EMOJI.test(entry)) emoji.push(["", entry]);
    else emoji[emoji.length - 1][0] += `${entry} `;
  const emojiFor = finder(
    emoji.flatMap(([words, emoji]) =>
      listed(words).map((word) => [exactly(word), emoji] as const),
    ),
  );
  const [before, paused] = [phrases.leadIns, phrases.pausedLeadIns].map(source);
  const sign = `[${PAUSES}]+`;
  const { attached } = phrases;
  /** A word, and what it is without another one that is attached to it. */
  const parts = (word: string) => {
    const plain = bareWord(word).replaceAll("’", "'");
    return attached ? [plain, plain.replace(attached, "")] : [plain];
  };
  const remembered = (isOne: (word: string) => boolean) => {
    const known = new Map<string, boolean>();
    return (word: string) => {
      const answer = known.get(word) ?? isOne(word);
      known.set(word, answer);
      return answer;
    };
  };
  const oneOf = (some: readonly string[], key = keyOf) => {
    // The sign before a word is no part of it: "'t" is "t" in a text.
    const find = finder(
      some.map((word) => [key(word.replace(/^'/u, "")), true]),
    );
    return remembered((word) => parts(word).some((part) => !!find(key(part))));
  };
  const { noTopics = [] } = phrases;
  const [articles, others, after] = [
    phrases.articles,
    phrases.beforeThings,
    phrases.afterThings,
  ].map((some) => new Set(listed(some).map(keyOf)));
  return {
    lineOf,
    isSmall: oneOf(listed(phrases.small)),
    isVague: oneOf([...listed(phrases.vague), ...datesIn(language)], exactly),
    isNoTopic: remembered((word) =>
      parts(word).some((part) => noTopics.some((kind) => kind.test(part))),
    ),
    isStrong: oneOf(listed(phrases.strong), exactly),
    emojiOf(word: string) {
      const plain = exactly(parts(word).at(-1)!);
      const others = (phrases.forms ?? []).map(([ending, instead]) =>
        plain.replace(ending, instead),
      );
      return [plain, ...others]
        .filter((other) => other === plain || other.length > 2)
        .map(emojiFor)
        .find(Boolean);
    },
    isArticle: (word: string) => articles.has(keyOf(bareWord(word))),
    leadIn:
      (before || paused) &&
      new RegExp(
        `^(?:${[
          before && ` (?:${before})(?: ${sign})*`,
          paused && ` (?:${paused})(?: ${sign})+`,
        ]
          .filter(Boolean)
          .join("|")})+ `,
        "u",
      ),
    openings: matcher(phrases.openings, "^"),
    dangling: matcher(phrases.dangling, "^"),
    takeaways: matcher(phrases.takeaways),
    smallTalk: matcher(phrases.smallTalk),
    turns: matcher(phrases.turns),
    steps: matcher(phrases.steps),
    about: new RegExp(` (?:${longestFirst(about)})`, "du"),
    numbers: matcher(phrases.numbers),
    you: matcher(phrases.you),
    clauses:
      phrases.clauses &&
      new RegExp(` (?=(?:${source(phrases.clauses)}) )`, "gu"),
    announces(word: string, before: string, next: string) {
      const beforeThing = (word: string) => {
        const key = keyOf(word);
        return articles.has(key) || others.has(key);
      };
      if (beforeThing(before) || after.has(keyOf(next))) return true;
      // "L'amour" has its article in it.
      const [plain, rest = plain] = parts(word);
      const [own] = plain.split("'");
      return rest !== plain && plain.endsWith(rest) && beforeThing(own);
    },
    stem: (word: string) =>
      word.length > long ? word.replace(phrases.endings, "") : word,
    attached,
    noThings: phrases.noThings,
    verbs: phrases.verbs,
    inflected: phrases.inflected,
    singular: phrases.singular ?? [],
  };
}
type Tongue = ReturnType<typeof compile>;

/** What is known about the languages of a video. */
export type Idiom = {
  languages: readonly Language[];
  /** Whether there is a list of phrases for any of them. */
  isKnown: boolean;
  /** Whether a word is only the sound of somebody who is thinking. */
  isFiller: Hesitates;
  isSmall(word: string): boolean;
  /**
   * Whether a word is small, or names no topic. A name is one, even if it looks
   * like something else.
   */
  saysNothing(word: string, isName?: boolean): boolean;
  isStrong(word: string): boolean;
  emojiOf(word: string): string | undefined;
  /** A sentence without hesitations and what is said before the point. */
  tidy(text: string): string;
  opensStrongly(text: string): boolean;
  pointsBack(text: string): boolean;
  isTakeaway(text: string): boolean;
  isSmallTalk(text: string): boolean;
  /** Whether somebody comes to something else. */
  changesTopic(text: string): boolean;
  /** With which words somebody counts: "step two" or "the third reason". */
  stepIn(text: string): string | undefined;
  /** What somebody says that they are about to talk about. */
  topicOf(text: string): string | undefined;
  hasNumber(text: string): boolean;
  /** Whether somebody talks to the viewer. */
  addresses(text: string): boolean;
  /** Where in a text it could end. */
  clausesOf(text: string): number[];
  /** Whether a word names a thing, by those around it, if they can tell. */
  announces?(word: string, before?: string, after?: string): boolean;
  /** Whether a word is hardly a thing, by how it ends. */
  isNoThing(word: string, about: { isNamed: boolean; count: number }): boolean;
  /** A word without another one that is attached to it, and without signs. */
  nameOf(word: string): string;
  /** What is the same in several forms of a word. */
  stem(word: string): string;
  /** Whether nobody would write a word like that on its own. */
  isInflected(word: string): boolean;
  /** The same word in a form that is better on its own. */
  singular(word: string): string;
};

const tongues = new Map<Language, Tongue>();
function tongueOf(language: Language): Tongue | undefined {
  const known = tongues.get(language);
  const phrases = PHRASES[language];
  if (known || !phrases) return known;
  const tongue = compile(language, phrases);
  tongues.set(language, tongue);
  return tongue;
}

function build(languages: readonly Language[]): Idiom {
  const known = languages.flatMap((language) => tongueOf(language) ?? []);
  type Matcher =
    | "openings"
    | "dangling"
    | "takeaways"
    | "smallTalk"
    | "turns"
    | "numbers"
    | "you";
  const says = (matcher: Matcher) => (text: string) =>
    known.some((tongue) => {
      const pattern = tongue[matcher];
      return !!pattern && pattern.test(tongue.lineOf(text).text);
    });
  const isFiller = hesitationsIn(languages);
  const isSmall = (word: string) =>
    known.some((tongue) => tongue.isSmall(word));
  const hasNumber = says("numbers");
  return {
    languages,
    isKnown: known.length > 0,
    isFiller,
    isSmall,
    saysNothing: (word, isName) =>
      isSmall(word) ||
      known.some(
        (tongue) => tongue.isVague(word) || (!isName && tongue.isNoTopic(word)),
      ),
    isStrong: (word) => known.some((tongue) => tongue.isStrong(word)),
    emojiOf(word) {
      for (const tongue of known) {
        const emoji = tongue.emojiOf(word);
        if (emoji) return emoji;
      }
    },
    tidy(text) {
      const spoken = wordsOf(text)
        .filter((word, at, words) => !isFiller(word, words[at - 1]))
        .join(" ");
      let point = spoken;
      for (const { leadIn, lineOf } of known) {
        if (!leadIn) continue;
        const { text: line, places } = lineOf(point);
        const [said] = line.match(leadIn) ?? [""];
        const from = places.get(said.length);
        if (from) point = signsOf(point.slice(0, from)) + point.slice(from);
      }
      return point.replace(/^[¿¡]*\p{Ll}/u, (begin) => begin.toUpperCase());
    },
    opensStrongly: says("openings"),
    pointsBack: says("dangling"),
    isTakeaway: says("takeaways"),
    isSmallTalk: says("smallTalk"),
    changesTopic: says("turns"),
    stepIn(text) {
      for (const { lineOf, steps } of known) {
        const [step] = (steps && lineOf(text).text.match(steps)) || [];
        if (step) return step.trim();
      }
    },
    topicOf(text) {
      for (const { about, isArticle, isVague, lineOf } of known) {
        const { text: line, places } = lineOf(text);
        const match = line.match(about);
        const [from, to] = match?.indices?.slice(1).find(Boolean) ?? [];
        if (!match || from === undefined || to === undefined) continue;
        const said = text.slice(places.get(from), places.get(to));
        const words = wordsOf(said.replace(QUOTES, ""));
        // Where the topic comes first, a sentence may have begun before it.
        const isLoose = (word: string) =>
          from === match.index! + 1
            ? isSmall(word) || isVague(word)
            : isArticle(word);
        while (words.length && isLoose(words[0])) words.shift();
        // "Marriage, then" is about marriage.
        while (words.length && isSmall(words[words.length - 1])) words.pop();
        if (words.length) return words.join(" ");
      }
    },
    hasNumber: (text) => /\p{Nd}/u.test(text) || hasNumber(text),
    addresses: says("you"),
    clausesOf: (text) =>
      known.flatMap(({ clauses, lineOf }) => {
        if (!clauses) return [];
        const { text: line, places } = lineOf(text);
        return [...line.matchAll(clauses)].flatMap(
          ({ index }) => places.get(index + 1) ?? [],
        );
      }),
    ...(known.length && {
      announces: (word, before = "", after = "") =>
        NUMBER.test(before) ||
        known.some((tongue) => tongue.announces(word, before, after)),
    }),
    isNoThing: (word, { isNamed, count }) =>
      known.some(
        ({ noThings, verbs }) =>
          (count < 2 && noThings?.test(word)) ||
          (!isNamed && verbs?.test(word)),
      ),
    nameOf: (word) =>
      known.reduce(
        (rest, { attached }) => (attached ? rest.replace(attached, "") : rest),
        bareWord(word).replaceAll("’", "'"),
      ),
    stem: (word) => known.reduce((rest, tongue) => tongue.stem(rest), word),
    isInflected: (word) =>
      known.some(({ inflected }) => inflected?.test(word.toLowerCase())),
    singular: (word) =>
      known.reduce((rest, { singular }) => {
        const [ending, instead = ""] =
          singular.find(([ending]) => ending.test(rest)) ?? [];
        return ending ? rest.replace(ending, instead) : rest;
      }, word),
  };
}

const idioms = new Map<string, Idiom>();
/** What is known about some languages, with the most common one first. */
export function idiomFor(languages: readonly Language[]): Idiom {
  // What is only guessed is English as well, but nobody can be sure of it.
  const key = languages === GUESS ? "?" : languages.join();
  const idiom = idioms.get(key) ?? build(languages);
  idioms.set(key, idiom);
  return idiom;
}
export const ENGLISH = idiomFor(["en"]);

/** How people talk in a video, by its words or its captions. */
export const idiomOf = (said: Said): Idiom => idiomFor(languagesIn(said));
