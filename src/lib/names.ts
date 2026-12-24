import { idiomFor, type Idiom } from "./idiom";
import { languagesOf } from "./spoken-language";
import {
  readWords,
  textOf,
  withCapital,
  type Heard,
  type Reading,
} from "./follow-script";
import { ENDS_SENTENCE } from "./sentences";
import {
  amountOf,
  changesMeaning,
  lettersOf,
  soundOf,
  soundsAlike,
} from "./word-likeness";

/**
 * Speech models write a name that they do not know like it sounds: "cooper
 * netties" for Kubernetes. This finds such places. Without a script there is
 * nothing around them to go by, and ordinary words sound like names more often
 * than one would think: "with" like Vite, "some" like Zoom. So whatever is only
 * alike is a question, and the answer is remembered for the next time.
 */

/** What somebody has said about a way in which a name was heard. */
export type Spelling = {
  said: string;
  name: string;
  /** Otherwise it was heard right, and is something else than the name. */
  isName: boolean;
};
export type KnownNames = {
  names: readonly string[];
  spellings: readonly Spelling[];
};
export const NAME_LIMITS = {
  names: 500,
  nameCharacters: 100,
  spellings: 5_000,
};

/** The names in a text: one on each line, or in a line with commas. */
export function namesOf(text: string): string[] {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/^\s*[-–—*•·]\s+/, "").trim())
    .filter(Boolean);
  const names = (lines.length > 1 ? lines : text.split(/[,;]/))
    .map((name) => name.replace(/\s+/g, " ").trim())
    .map((name) => name.slice(0, NAME_LIMITS.nameCharacters))
    .filter(lettersOf);
  return [...new Set(names)].slice(0, NAME_LIMITS.names);
}

/** What was said, without anything that is only a way to write it. */
const spellingOf = (said: string) =>
  said.split(/\s+/).map(lettersOf).filter(Boolean).join(" ");
/** Remembers what somebody has decided. The latest answer counts. */
export function withSpellings(
  known: KnownNames,
  decided: readonly Spelling[],
): KnownNames {
  const spellings = new Map<string, Spelling>();
  for (const spelling of [...known.spellings, ...decided]) {
    const said = spellingOf(spelling.said);
    const key = `${said} → ${spelling.name}`;
    // The latest ones are at the end, which is where they are kept.
    spellings.delete(key);
    if (said) spellings.set(key, { ...spelling, said });
  }
  return {
    ...known,
    spellings: [...spellings.values()].slice(-NAME_LIMITS.spellings),
  };
}

/** So many words can become one name. */
const WINDOW = 4;
/** Names with less to hear than this are only recognized as names. */
const SHORT = 3;
const LONG = 4.5;
/** From which likeness on it may be a name, from the measurements for this. */
const ALIKE = { good: 0.86, name: 0.74, words: 0.76 };
/** From which likeness on several words most likely are the name. */
const SURE = 0.9;

/** What there is to hear of a name or of some words. */
type Sound = { text: string; amount: number; counts: Uint8Array };
/** A way to write a name: all of it, or the first or last name of somebody. */
type Form = {
  text: string;
  letters: string;
  words: string[];
  /** As one word, and as several where it looks like that. */
  sounds: Sound[];
  isPart: boolean;
};
type Token = Heard & {
  sound: string;
  /** An everyday word that says little on its own. */
  isSmall: boolean;
  /** Only the sound of somebody who is thinking. */
  isFiller: boolean;
};
/** Something that was heard, and the name that it is or may be. */
export type FoundName = Reading & {
  name: string;
  /** Somebody has said what it is. */
  isKnown?: boolean;
  /** An ordinary word that was the name before, but does not have to be. */
  isWord?: boolean;
};
type Match = {
  found: FoundName;
  form: Form;
  /** How much speaks for this name among those for the same words. */
  value: number;
  /** How much of what was said it explains. */
  weight: number;
};

const isCapital = (word: string) => /^\p{Lu}/u.test(word);
/** Written like any other name, with nothing that is special about it. */
const isPlain = (text: string) =>
  text.split(" ").every((word) => /^\p{Lu}[^\p{Lu}.]*$/u.test(word));
const isLow = (text: string) => text === text.toLowerCase();
const hasNumber = (text: string) => /\p{N}/u.test(text);

/** Consonants that are not taken for each other, each in a class of its own. */
const CONSONANTS = ["p", "t", "k", "sx", "mn", "l", "r", "f"];
const classOf = (letter: string) =>
  CONSONANTS.findIndex((letters) => letters.includes(letter));
function hear(text: string): Sound {
  const counts = new Uint8Array(CONSONANTS.length);
  for (const letter of text) {
    const at = classOf(letter);
    if (at >= 0) counts[at]++;
  }
  return { text, amount: amountOf(text), counts };
}
/** Where two words meet, the same sound is only heard once. */
const together = (sounds: readonly string[]) =>
  sounds.join("").replace(/(.)\1+/gu, "$1");
/** The words in "ClipRune", "Next.js" and "Coca-Cola". */
const PARTS =
  /[^\p{L}\p{M}]+|(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u;
function soundsOf(name: string): Sound[] {
  const letters = lettersOf(name);
  // Numbers sound different in every language.
  if (hasNumber(letters)) return [];
  const parts = name.split(PARTS).map(lettersOf).map(soundOf);
  return [...new Set([soundOf(letters), together(parts)])].map(hear);
}

function formsOf(names: readonly string[]): Form[] {
  const forms = new Map<string, Form>();
  const add = (text: string, isPart: boolean) => {
    const letters = lettersOf(text);
    if (!letters || forms.has(text)) return;
    const words = text.split(" ");
    forms.set(text, { text, letters, words, sounds: soundsOf(text), isPart });
  };
  for (const name of names) add(name, false);
  for (const name of names) {
    // People are called by one of their names, once they are introduced.
    const words = name.split(" ");
    if (words.length > 1 && words.length < 4 && words.every(isCapital))
      for (const word of words) if (lettersOf(word).length > 3) add(word, true);
  }
  return [...forms.values()];
}

/** What belongs to the sentence, not to the name: "ClipRune's", "l'OpenAI". */
const ENDING = /(?:['’]s|(?<=.{3})(?:['’]\p{L}{1,4}|(?<![s'’])s))$/u;
const BEGINNING = /^\p{L}{1,5}['’](?=\p{L}{3})/u;
/** Adds how words sound. Most words are said many times. */
function createListener({ isSmall, isFiller }: Idiom) {
  const known = new Map<string, Omit<Token, keyof Heard>>();
  const listen = (heard: Heard): Token => {
    const { word, letters } = heard;
    let about = known.get(word);
    if (!about) {
      about = {
        sound: soundOf(letters),
        isSmall: isSmall(word),
        isFiller: isFiller(word),
      };
      known.set(word, about);
    }
    return { ...heard, ...about };
  };
  /** Only a part of the word, with the rest of it around. */
  const cut = (
    { opening, word, closing, begins }: Token,
    from: number,
    to = word.length,
  ) =>
    listen({
      opening: opening + word.slice(0, from),
      word: word.slice(from, to),
      closing: word.slice(to) + closing,
      letters: lettersOf(word.slice(from, to)),
      begins,
    });
  return {
    listen,
    withoutEnding(token: Token) {
      const at = token.word.search(ENDING);
      return at < 0 ? undefined : cut(token, 0, at);
    },
    withoutBeginning(token: Token) {
      const [beginning] = BEGINNING.exec(token.word) ?? [];
      return beginning && cut(token, beginning.length);
    },
  };
}

/** Some words in a row, and what can be said about them. */
type Window = {
  tokens: readonly Token[];
  said: string;
  letters: string;
  /** Missing where nothing can be guessed from it. */
  sound?: Sound;
  hasPause: boolean;
  hasSmall: boolean;
  /** The speech model took it for a name, too. */
  isName: boolean;
  /** It took it for something that people say every day. */
  isWord: boolean;
};
function windowOf(tokens: readonly Token[], areTelling: boolean): Window {
  const [first] = tokens;
  const isOne = tokens.length === 1;
  const letters = tokens.map(({ letters }) => letters).join("");
  const hasPause = tokens
    .slice(0, -1)
    .some(({ closing }) => /[,;:…]/.test(closing));
  const isName = isOne && areTelling && !first.begins && isCapital(first.word);
  const isEveryday = tokens.every(({ isSmall }) => isSmall);
  const isGuess =
    !hasPause &&
    !hasNumber(letters) &&
    !isEveryday &&
    !tokens.some(({ isFiller }) => isFiller);
  return {
    tokens,
    said: textOf(tokens),
    letters,
    ...(isGuess && { sound: hear(together(tokens.map(({ sound }) => sound))) }),
    hasPause,
    hasSmall: tokens.some(({ isSmall }) => isSmall),
    isName,
    isWord: isEveryday || (isOne && !isName && !hasNumber(letters)),
  };
}

/** How many of the different words can be names, and how many more. */
const CAPITALS = { share: 0.2, more: 2 };
/**
 * Whether a capital letter tells something about a word. German writes every
 * noun like that, and some captions have capitals everywhere.
 */
function areCapitalsTelling(tokens: readonly Token[]): boolean {
  const words = new Set<string>();
  for (const { word, begins, isSmall } of tokens)
    if (!begins && !isSmall) words.add(word);
  const capitals = [...words].filter(isCapital).length;
  return capitals <= CAPITALS.share * words.size + CAPITALS.more;
}

/** How much two sounds are alike if that is enough, or else 0. */
function likeness(one: Sound, other: Sound, limit: number): number {
  const room = (1 - limit) * Math.max(one.amount, other.amount) + 1e-9;
  if (Math.abs(one.amount - other.amount) > room) return 0;
  // What one of them has more of has to be changed, whatever the order is.
  let [missing, extra] = [0, 0];
  for (let at = 0; at < one.counts.length; at++) {
    const more = one.counts[at] - other.counts[at];
    if (more > 0) extra += more;
    else missing -= more;
  }
  if (missing > room || extra > room) return 0;
  const found = soundsAlike(one.text, other.text);
  return found < limit ? 0 : found;
}
/** Whether some words are this name, or may be, and how much speaks for it. */
function compare(
  window: Window,
  form: Form,
): { value: number; same: boolean } | undefined {
  const { tokens, said, letters, sound, hasPause, hasSmall, isName } = window;
  const isOne = tokens.length === 1;
  if (letters === form.letters) {
    if (said === form.text) return { value: 1, same: true };
    if (said.toLowerCase() !== form.text.toLowerCase())
      return { value: 1, same: !hasSmall && !hasPause && !form.isPart };
    // An apple is not always Apple, but a youtube is nothing else.
    if (form.isPart || (isOne && hasSmall)) return;
    return { value: 1, same: !isPlain(form.text) };
  }
  if (!sound) return;
  let value = 0;
  for (const other of form.sounds) {
    const isLong = other.amount >= LONG;
    const limit =
      other.amount < SHORT
        ? isName
          ? ALIKE.good
          : Infinity
        : !isLong
          ? ALIKE.good
          : isName
            ? ALIKE.name
            : isOne || hasSmall
              ? ALIKE.good
              : ALIKE.words;
    value = Math.max(value, likeness(sound, other, limit));
  }
  if (!value || changesMeaning(letters, form.letters)) return;
  // Somebody who is called by one name is not called "and" as well.
  const others = tokens.filter(({ word }) => !form.words.includes(word));
  if (others.every(({ isSmall }) => isSmall)) return;
  // A single word can be another one: Steven is not Stephen.
  const isSure = value >= SURE && !isOne && !hasSmall;
  return { value, same: isSure && form.sounds[0].amount >= LONG };
}

/** Those which explain most of what was said, without any overlap. */
function choose(matches: readonly Match[], count: number): FoundName[] {
  const endingAt = new Map<number, Match[]>();
  for (const match of matches) {
    const { to } = match.found;
    endingAt.set(to, [...(endingAt.get(to) ?? []), match]);
  }
  const best: { total: number; match?: Match }[] = [{ total: 0 }];
  for (let to = 1; to <= count; to++) {
    best[to] = { total: best[to - 1].total };
    for (const match of endingAt.get(to) ?? []) {
      const total = best[match.found.from].total + match.weight;
      if (total > best[to].total) best[to] = { total, match };
    }
  }
  const chosen: FoundName[] = [];
  for (let at = count; at > 0;) {
    const found = best[at].match?.found;
    if (found) chosen.push(found);
    at = found ? found.from : at - 1;
  }
  return chosen.reverse();
}

/**
 * Where names were heard that are written in another way, in the order of the
 * words.
 */
export function findNames(
  texts: readonly string[],
  { names, spellings }: KnownNames,
): FoundName[] {
  const forms = formsOf(names);
  if (!forms.length) return [];
  const answers = new Map<string, Spelling[]>();
  for (const spelling of spellings)
    answers.set(spelling.said, [
      ...(answers.get(spelling.said) ?? []),
      spelling,
    ]);
  const matches: Match[] = [];
  const refused: Match[] = [];
  const words = readWords(texts);
  const idiom = idiomFor(languagesOf(words.map(({ word }) => word)));
  const { listen, withoutEnding, withoutBeginning } = createListener(idiom);
  const tokens = words.map(listen);
  const areTelling = areCapitalsTelling(tokens);
  const look = (from: number, tokens: readonly Token[]) => {
    const window = windowOf(tokens, areTelling);
    const [first, last] = [tokens[0], tokens[tokens.length - 1]];
    const given = answers.get(tokens.map(({ letters }) => letters).join(" "));
    const own: Match[] = [];
    for (const form of forms) {
      const answer = given?.find(({ name }) => name === form.text);
      const heard = compare(window, form);
      const match = answer ? { value: 1, same: answer.isName } : heard;
      if (!match) continue;
      // Terms in small letters begin a sentence like any other word.
      const isTerm = isLow(form.text) && isCapital(first.word);
      // One name is more likely than two next to each other.
      const weight = match.value * form.letters.length - 0.5;
      const found: FoundName = {
        from,
        to: from + tokens.length,
        opening: first.opening,
        closing: last.closing,
        said: window.said,
        written: isTerm ? withCapital(form.text) : form.text,
        name: form.text,
        same: match.same,
        ...(answer && { isKnown: true }),
        ...(answer?.isName &&
          !heard?.same &&
          window.isWord && { isWord: true }),
      };
      // Somebody who knows it is right, and letters say more than sounds.
      const isSpelled = window.letters === form.letters;
      const value = match.value + (answer ? 2 : isSpelled ? 1 : 0);
      if (answer && !answer.isName)
        refused.push({ found, form, value, weight: 0.1 });
      else own.push({ found, form, value, weight });
    }
    // The same words are the name that they sound like most.
    const best = Math.max(...own.map(({ value }) => value));
    matches.push(...own.filter(({ value }) => value === best));
  };
  tokens.forEach((first, from) => {
    const own = withoutBeginning(first);
    for (let to = from + 1; to <= tokens.length; to++) {
      const last = tokens[to - 1];
      if (to - from > WINDOW || !last.letters) break;
      const words = tokens.slice(from, to);
      const bare = withoutEnding(last);
      // Of two that fit equally well, the first one counts.
      if (bare) look(from, [...words.slice(0, -1), bare]);
      look(from, words);
      if (own) look(from, [own, ...words.slice(1)]);
      if (ENDS_SENTENCE.test(last.closing)) break;
    }
  });
  // What is no name for sure is none with another word next to it either.
  const open = matches.filter(
    ({ form, found }) =>
      !refused.some(
        (match) =>
          match.form === form &&
          match.found.from < found.to &&
          found.from < match.found.to,
      ),
  );
  return choose([...open, ...refused], tokens.length).filter(
    ({ said, written }) => said !== written,
  );
}
