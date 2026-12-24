import { latinHindiSound } from "./hindi";
import { idiomFor, type Idiom } from "./idiom";
import { ENDS_SENTENCE, wordsOf } from "./sentences";
import { languagesOf } from "./spoken-language";
import { changesMeaning, likeness, lettersOf, soundOf } from "./word-likeness";

/**
 * Finds out where somebody read from a script. Nobody reads like a machine:
 * sentences are said twice, paragraphs are left out, and in between there are
 * remarks that nobody has written. So this looks for stretches that follow the
 * script, wherever they are in it, and has nothing to say about all the rest.
 */

/** Some words that were heard, and what the script says there. */
export type Reading = {
  /** The first of the words that were heard, and the one after the last. */
  from: number;
  to: number;
  /** The signs around them. */
  opening: string;
  closing: string;
  said: string;
  written: string;
  /**
   * Whether these are the same words, so that the script knows better how to
   * write them. Otherwise it was said in another way than it is written.
   */
  same: boolean;
};

/** A word and what is around it. */
export type Heard = {
  opening: string;
  word: string;
  closing: string;
  letters: string;
  /** The first word of a sentence. */
  begins: boolean;
};
type Written = Heard & {
  /** It is written with a capital, or with several, wherever it is. */
  isName: boolean;
  /** Where the quotes or brackets are closed that open here. */
  closedAt?: number;
  openedAt?: number;
};
/** Heard words from and up to, and those of the script that they are. */
type Pair = {
  from: number;
  to: number;
  first: number;
  end: number;
  same: boolean;
};

/** What it takes to go on somewhere else in the script, in words that match. */
const JUMP = 3;
/** Words of the script that somebody leaves out without going elsewhere. */
const NEAR = 24;
/** What it costs to leave out a word of the script, or to say one more. */
const LEFT_OUT = 0.12;
const ADDED = 0.04;
/** Longer remarks than this belong to nothing in the script. */
const REMARK = 12;
/** How many ways are followed at once, which keeps long texts fast. */
const WAYS = 48;
/** Words that are found this often in a script say where somebody is. */
const RARE = 4;
/** Words this far away from all others belong to a remark. */
const STRAY = 4;
/** Fewer words than this can be the same ones by accident. */
const LEAST_WORDS = 3;
const LEAST_WEIGHT = 1.5;
/** More words than this in place of others are a remark, not a wording. */
const WORDING = 3;
/** How many words may be missing where both begin, or where both end. */
const EDGE = 4;

/**
 * From which likeness on two words are the same one. What sounds nearly like a
 * name, and is none, was misheard. Other words are mostly heard right.
 */
const ALIKE = { word: 0.82, name: 0.66, otherName: 0.74 };
/** Where the script is not followed on both sides, it takes more than that. */
const ALIKE_AT_THE_EDGE = { word: 0.95, name: 0.82, otherName: 0.9 };

const OPENING = /^[^\p{L}\p{N}$€£¥₹#@+]*/u;
const CLOSING = /[^\p{L}\p{N}\p{M}%‰$€£¥₹°+#]*$/u;
/** Signs which come in pairs. */
const PAIRED = /["“”„«»‹›()[\]¡¿]/gu;
/** Signs that writers put around words which they want to stress. */
const STRESS = /^[*_~`]+(?=.)|[*_~`]+(?=[^\p{L}\p{N}]*$)/gu;
const isCapital = (text: string) => /^\p{Lu}/u.test(text);
/** The first letter is a capital, and no other one. */
const isPlain = (text: string) => /^\p{Lu}[^\p{Lu}]*$/u.test(text);
/** In English, this word is always written with a capital. */
const isI = (text: string) => /^I(?:['’]\p{L}+)?$/u.test(text);
export const withCapital = (text: string) =>
  text.replace(/^\p{L}/u, (letter) => letter.toUpperCase());
const withoutCapital = (text: string) =>
  text.replace(/^\p{L}/u, (letter) => letter.toLowerCase());

export function readWords(texts: readonly string[]): Heard[] {
  let begins = true;
  return texts.map((text) => {
    const [opening] = OPENING.exec(text)!;
    const rest = text.slice(opening.length);
    const [closing] = CLOSING.exec(rest)!;
    const read = {
      opening,
      word: rest.slice(0, rest.length - closing.length),
      closing,
      letters: lettersOf(text),
      begins,
    };
    if (read.letters) begins = ENDS_SENTENCE.test(text);
    return read;
  });
}
const namesIn = (words: readonly Heard[]) =>
  new Set(
    words
      .filter(({ word, begins }) => isCapital(word) && !begins && !isI(word))
      .map(({ letters }) => letters),
  );

/** What can be learned from a script besides its words. */
type Habits = { knowsCase: boolean; isLoud: boolean; knowsSigns: boolean };
/** The words of a script, without what only its reader needs to know. */
function readScript(script: string): { words: Written[]; habits: Habits } {
  const read = script
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(
      /[^\S\n]*\[[^\]\n]*\](?:[^\S\n]*([.,;:!?…]))?/g,
      (_, sign?: string) => sign ?? " ",
    )
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-–—*•·+#>]+|\d+[.)])\s+/, ""))
    .flatMap((line) =>
      readWords(wordsOf(line).map((text) => text.replace(STRESS, ""))),
    )
    .filter(({ letters }) => letters);
  const long = read.filter(({ letters }) => letters.length > 3);
  const loud = long.filter(({ word }) => word === word.toUpperCase());
  const ends = read.filter(({ closing }) => ENDS_SENTENCE.test(closing));
  // Some are all in capitals, and some have none at all.
  const isLoud = loud.length * 2 > long.length;
  const habits = {
    isLoud,
    knowsCase: !isLoud && read.some(({ word }) => isCapital(word)),
    // Sentences have about fifteen words, and never forty.
    knowsSigns: ends.length * 40 >= read.length,
  };
  const names = namesIn(read);
  const words = read.map((word): Written => {
    const unusual = /\p{Lu}|\p{L}\.\p{L}/u.test(word.word.slice(1));
    const isName = unusual || (isCapital(word.word) && names.has(word.letters));
    return { ...word, isName: isName && !isLoud };
  });
  const open: { at: number; end: RegExp }[] = [];
  words.forEach((word, at) => {
    if (/[¡¿]/.test(word.opening)) open.push({ at, end: /[!?]/ });
    else if (/["“”„«»‹›([]/.test(word.opening))
      open.push({ at, end: /["“”„«»‹›)\]]/ });
    if (!open.at(-1)?.end.test(word.closing)) return;
    word.openedAt = open.pop()!.at;
    words[word.openedAt].closedAt = at;
  });
  return { words, habits };
}

/** Words that sound the same are the same for finding the way. */
const keyOf = ({ letters }: Pick<Heard, "letters">) => {
  const sound = soundOf(letters);
  return sound.length < 3 ? letters : `${sound} `;
};

/** Two words that match, and what was read before them. */
type Step = {
  heard: number;
  script: number;
  weight: number;
  score: number;
  before?: Step;
  /** Whether it goes on from there, or somewhere else in the script. */
  goesOn: boolean;
};
/** Single words that match, on the most likely way through the script. */
function findWay(heard: readonly Heard[], script: readonly Written[]): Step[] {
  // Numbers are compared faster than words.
  const numbers = new Map<string, number>();
  const words = Int32Array.from(script, (word) => {
    const key = keyOf(word);
    if (!numbers.has(key)) numbers.set(key, numbers.size);
    return numbers.get(key)!;
  });
  const spoken = heard.map((word) => numbers.get(keyOf(word)) ?? -1);
  const pairOf = (one: number, other: number) => one * numbers.size + other;
  const places = placesOf([...words]);
  const pairs = placesOf(
    Array.from(words.subarray(1), (word, at) => pairOf(words[at], word)),
  );
  /** Rare and long words say more about where somebody is. */
  const weights = [...numbers].map(
    ([key, word]) =>
      Math.min(1, key.length / 4) *
      (0.3 + 0.7 / Math.sqrt(places.get(word)!.length)),
  );
  let best: Step | undefined;
  /** Where somebody may be in the script, and the best way there. */
  const ways = new Map<number, Step>();
  spoken.forEach((word, index) => {
    if (word < 0) return;
    const weight = weights[word];
    const found = new Map<number, Step>();
    const add = (step: Step) => {
      const known = found.get(step.script);
      if (!known || step.score > known.score) found.set(step.script, step);
    };
    for (const [place, before] of ways) {
      const added = index - before.heard - 1;
      if (added > REMARK) {
        ways.delete(place);
        continue;
      }
      const end = Math.min(words.length, place + 1 + NEAR);
      for (let next = place + 1; next < end; next++)
        if (words[next] === word) {
          const left = next - place - 1;
          add({
            heard: index,
            script: next,
            weight,
            score: before.score - LEFT_OUT * left - ADDED * added + weight,
            before,
            goesOn: true,
          });
        }
    }
    // Nobody goes on elsewhere with a single word that is all over the script.
    const all = places.get(word)!;
    const next = spoken[index + 1] ?? -1;
    const starts =
      all.length <= RARE
        ? all
        : (next >= 0 && pairs.get(pairOf(word, next))) || [];
    const before = best && best.score > JUMP ? best : undefined;
    for (const place of nearest(starts, best?.script ?? 0))
      add({
        heard: index,
        script: place,
        weight,
        score: (before ? before.score - JUMP : 0) + weight,
        before,
        goesOn: false,
      });
    for (const [place, step] of found) {
      const known = ways.get(place);
      // What is not much worse, but later, is the better place to go on from.
      if (!known || step.score > known.score - 0.3) ways.set(place, step);
      if (!best || step.score > best.score) best = step;
    }
    if (ways.size > 2 * WAYS)
      [...ways]
        .sort(([, a], [, b]) => b.score - a.score)
        .slice(WAYS)
        .forEach(([place]) => ways.delete(place));
  });
  const way: Step[] = [];
  for (let step = best; step; step = step.before) way.push(step);
  return way.reverse();
}
function placesOf(words: readonly number[]) {
  const places = new Map<number, number[]>();
  words.forEach((word, at) => {
    const known = places.get(word);
    if (known) known.push(at);
    else places.set(word, [at]);
  });
  return places;
}
/** Some of many places, on both sides of another one. */
function nearest(places: readonly number[], to: number): readonly number[] {
  if (places.length <= WAYS) return places;
  const after = places.findIndex((place) => place > to);
  const middle = after < 0 ? places.length : after;
  return places.slice(Math.max(0, middle - WAYS / 2), middle + WAYS / 2);
}

const join = (
  words: readonly Pick<Heard, "letters">[],
  from: number,
  to: number,
) =>
  words
    .slice(from, to)
    .map(({ letters }) => letters)
    .join("");
/** Tells how much two words are alike, from 0 to 1. */
type Compare = typeof likeness;
/** Everybody writes Hindi with Latin letters in another way. */
const latinHindi: Compare = (said, written) =>
  latinHindiSound(said) === latinHindiSound(written)
    ? 1
    : likeness(said, written);
/** How much speaks for some words being the same ones, or 0. */
function sameness(
  heard: readonly Heard[],
  script: readonly Written[],
  { from, to, first, end }: Omit<Pair, "same">,
  compare: Compare,
  limits = ALIKE,
): number {
  const words = script.slice(first, end);
  const said = join(heard, from, to);
  const written = join(words, 0, words.length);
  // A name does not make it easier for the words next to it.
  const names = words.filter(({ isName }) => isName);
  const share = join(names, 0, names.length).length / written.length;
  const { name, otherName } = limits;
  const forNames = isCapital(heard[from].word) ? otherName : name;
  const limit = limits.word + (forNames - limits.word) * share;
  const isOther =
    to - from === end - first &&
    heard.slice(from, to).some(({ letters }, at) => {
      const other = script[first + at].letters;
      return changesMeaning(letters, other) && compare(letters, other) < 1;
    });
  const found = isOther ? 0 : compare(said, written);
  return found < limit
    ? 0
    : (found - limit + 0.01) * Math.max(said.length, written.length);
}
/** How many words may have been heard as how many others. */
const GROUPS = [
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 2],
  [2, 3],
  [3, 2],
];

type Gap = Omit<Pair, "same">;
/** The most plausible pairs of words between two that are the same. */
function pairBetween(
  heard: readonly Heard[],
  script: readonly Written[],
  { from, to, first, end }: Gap,
  compare: Compare,
): Pair[] {
  const [wide, high] = [to - from, end - first];
  const gains = Array.from(
    { length: wide + 1 },
    () => new Float64Array(high + 1),
  );
  const pairs = new Map<string, Pair>();
  for (let i = wide - 1; i >= 0; i--)
    for (let j = high - 1; j >= 0; j--) {
      let gain = Math.max(gains[i + 1][j], gains[i][j + 1]);
      for (const [said, written] of GROUPS) {
        if (i + said > wide || j + written > high) continue;
        const pair = {
          from: from + i,
          to: from + i + said,
          first: first + j,
          end: first + j + written,
          same: true,
        };
        const more = sameness(heard, script, pair, compare);
        const all = more + gains[i + said][j + written];
        // Two words that are right on their own are no group.
        if (!more || all < gain + 0.001) continue;
        gain = all;
        pairs.set(`${i} ${j}`, pair);
      }
      gains[i][j] = gain;
    }
  const found: Pair[] = [];
  let [i, j] = [0, 0];
  while (i < wide && j < high) {
    const pair = pairs.get(`${i} ${j}`);
    if (pair) {
      found.push(pair);
      [i, j] = [pair.to - from, pair.end - first];
    } else if (gains[i + 1][j] >= gains[i][j + 1]) i++;
    else j++;
  }
  return found;
}
/** Words in place of others: said in another way than they are written. */
function reworded(
  heard: readonly Heard[],
  gap: Gap,
  { isFiller }: Idiom,
): Pair[] {
  let { from, to } = gap;
  const { first, end } = gap;
  while (from < to && isFiller(heard[from].word)) from++;
  while (from < to && isFiller(heard[to - 1].word)) to--;
  const [said, written] = [to - from, end - first];
  if (!said || !written || said > WORDING || written > WORDING) return [];
  if (said !== written) return [{ from, to, first, end, same: false }];
  return Array.from({ length: said }, (_, at) => ({
    from: from + at,
    to: from + at + 1,
    first: first + at,
    end: first + at + 1,
    same: false,
  }));
}
/** The word right before or after those that were read, if it is alike. */
function nextTo(
  heard: readonly Heard[],
  script: readonly Written[],
  edge: Pair,
  direction: -1 | 1,
  /** How far words can be used. */
  limit: number,
  compare: Compare,
): Pair | undefined {
  let [best, most]: [Pair | undefined, number] = [undefined, 0];
  for (const [said, written] of GROUPS) {
    const pair =
      direction < 0
        ? {
            from: edge.from - said,
            to: edge.from,
            first: edge.first - written,
            end: edge.first,
            same: true,
          }
        : {
            from: edge.to,
            to: edge.to + said,
            first: edge.end,
            end: edge.end + written,
            same: true,
          };
    if (pair.first < 0 || pair.end > script.length) continue;
    if (direction < 0 ? pair.from < limit : pair.to > limit) continue;
    const found = sameness(heard, script, pair, compare, ALIKE_AT_THE_EDGE);
    if (found > most) [best, most] = [pair, found];
  }
  return best;
}

/** Leaves out single words of a remark at both ends that happen to match. */
function withoutStrays(steps: readonly Step[]): readonly Step[] {
  const isFar = (at: number) => steps[at].heard - steps[at - 1].heard > STRAY;
  let [first, end] = [0, steps.length];
  while (first + 1 < end && isFar(first + 1)) first++;
  while (end - 1 > first && isFar(end - 1)) end--;
  return steps.slice(first, end);
}
/** Everything that was read, stretch by stretch. */
function findReadings(
  heard: readonly Heard[],
  script: readonly Written[],
  idiom: Idiom,
): Pair[][] {
  const isHindi = idiom.languages.includes("hi");
  const compare = isHindi ? latinHindi : likeness;
  const stretches: Step[][] = [];
  for (const step of findWay(heard, script))
    if (step.goesOn) stretches[stretches.length - 1].push(step);
    else stretches.push([step]);
  const read = stretches
    .map(withoutStrays)
    .filter(
      (steps) =>
        steps.length >= LEAST_WORDS &&
        steps.reduce((sum, { weight }) => sum + weight, 0) >= LEAST_WEIGHT,
    );
  /** Fills the gaps between words that are known with what is found there. */
  const fill = (known: Pair[], find: (gap: Gap) => Pair[]) =>
    known.flatMap((pair, at) => {
      if (!at) return [pair];
      const { to: from, end: first } = known[at - 1];
      const gap = { from, to: pair.from, first, end: pair.first };
      return [...find(gap), pair];
    });
  /** Both begin and end together, so that is as good as a word that matches. */
  const edge = (from: number, first: number): Pair => ({
    from,
    to: from,
    first,
    end: first,
    same: true,
  });
  let used = 0;
  return read.map((steps, index) => {
    const known = steps.map((step) => ({
      from: step.heard,
      to: step.heard + 1,
      first: step.script,
      end: step.script + 1,
      same: true,
    }));
    const [first, last] = [known[0], known[known.length - 1]];
    if (!index && first.from <= EDGE && first.first <= EDGE)
      known.unshift(edge(0, 0));
    if (
      index === read.length - 1 &&
      heard.length - last.to <= EDGE &&
      script.length - last.end <= EDGE
    )
      known.push(edge(heard.length, script.length));
    const words = fill(known, (gap) =>
      pairBetween(heard, script, gap, compare),
    );
    // The first and the last words may have been misunderstood, too.
    const most = read[index + 1]?.[0].heard ?? heard.length;
    const before = () => nextTo(heard, script, words[0], -1, used, compare);
    const after = () => nextTo(heard, script, words.at(-1)!, 1, most, compare);
    for (let next; (next = before());) words.unshift(next);
    for (let next; (next = after());) words.push(next);
    used = words[words.length - 1].to;
    return fill(words, (gap) => reworded(heard, gap, idiom)).filter(
      ({ from, to }) => to > from,
    );
  });
}

/** How to write what was read, where it goes on and where it does not. */
function write(
  heard: readonly Heard[],
  script: readonly Written[],
  pairs: readonly Pair[],
  { knowsCase, isLoud, knowsSigns }: Habits,
  names: ReadonlySet<string>,
): Reading[] {
  /** Words that follow each other in both, by where they begin and end. */
  const runs: { first: number; end: number }[] = [];
  pairs.forEach(({ from, first, end }, at) => {
    const before = pairs[at - 1];
    const goesOn = before?.to === from && before.end === first;
    runs.push(goesOn ? runs[at - 1] : { first, end });
    runs[at].end = end;
  });
  return pairs.map(({ from, to, first, end, same }, at): Reading => {
    const run = runs[at];
    const [followsOn, goesOn] = [first > run.first, end < run.end];
    const said = heard.slice(from, to);
    const words = script.slice(first, end);
    const { word: start, begins, isName } = words[0];

    // The script knows where sentences begin, as long as it is followed. What
    // comes after a remark begins like it was heard.
    const isKnown = followsOn || (begins && said[0].begins);
    let spoken = textOf(said);
    let written = textOf(words);
    if (!knowsCase) {
      if (isLoud) written = written.toLowerCase();
      if (isCapital(said[0].word)) written = withCapital(written);
      if (written.toLowerCase() === spoken.toLowerCase()) written = spoken;
    } else if (isKnown) {
      const { word, letters } = said[0];
      const isUsual = isPlain(word) && !isI(word) && !names.has(letters);
      if (begins && isCapital(start)) spoken = withCapital(spoken);
      else if (said[0].begins && isUsual && !isName)
        spoken = withoutCapital(spoken);
    } else if (!isName && !isI(start)) {
      if (isCapital(said[0].word)) written = withCapital(written);
      else if (begins) written = withoutCapital(written);
    }

    // Quotes are of no use without the other half.
    const { closedAt = -1, opening } = words[0];
    const { openedAt = -1, closing } = words[words.length - 1];
    const isOpened = closedAt >= 0 && closedAt < run.end;
    const isClosed = openedAt >= run.first;
    const before = isOpened ? opening : without(opening);
    const after = isClosed ? closing : without(closing);
    const heardAfter = said[said.length - 1].closing;
    const ends =
      ENDS_SENTENCE.test(after) &&
      (ENDS_SENTENCE.test(heardAfter) || to === heard.length);
    return {
      from,
      to,
      opening: knowsSigns && (followsOn || isOpened) ? before : said[0].opening,
      closing: knowsSigns && (goesOn || ends) ? after : heardAfter,
      said: spoken,
      written,
      same,
    };
  });
}
/** Several words with the signs between them. */
export const textOf = (words: readonly Heard[]) =>
  words
    .map(({ opening, word, closing }, at) =>
      [at ? opening : "", word, at < words.length - 1 ? closing : ""].join(""),
    )
    .join(" ");
const without = (signs: string) => {
  const rest = signs.replace(PAIRED, "");
  return rest.trim() && rest;
};

/** Whether the script writes something else, and not only a capital letter. */
export const isCorrection = ({ said, written }: Reading) =>
  withCapital(said) !== withCapital(written);

/**
 * What the script says about words that were heard, in their order. There is
 * nothing about words that were said without it.
 */
export function readAlong(words: readonly string[], script: string): Reading[] {
  const written = readScript(script);
  const heard = readWords(words);
  const names = namesIn(heard);
  const idiom = idiomFor(languagesOf(words));
  return findReadings(heard, written.words, idiom).flatMap((pairs) =>
    write(heard, written.words, pairs, written.habits, names),
  );
}
