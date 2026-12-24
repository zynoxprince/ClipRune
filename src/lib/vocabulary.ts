import { idiomOf, type Idiom } from "./idiom";
import { bareWord, joinSentences, spokenSentences, wordsOf } from "./sentences";
import type { Cue } from "./types";

/** Long enough to hold one topic. */
const WINDOW_SECONDS = 45;

/** Above this share, capital letters are a matter of style. */
const SHOUTING = 0.45;
/** Above this share, a language like German capitalizes all of its nouns. */
const CAPITAL_NOUNS = 0.15;

/** What is said after one of these has nothing to do with the word before. */
const PAUSED = /[,;:!?…–—)\]»”"]$/u;

const isCapital = (word: string) => /^\p{Lu}/u.test(word);

/** What capital letters tell in a video. */
type Capitals = "nothing" | "names" | "nouns";
type Sentence = {
  /** With all signs, as they were heard. */
  said: readonly string[];
  words: readonly string[];
  /** Without what is attached to them. */
  forms: readonly string[];
};
const sentencesIn = (text: string, { nameOf }: Idiom): Sentence[] =>
  spokenSentences(text).map((sentence) => {
    const said = wordsOf(sentence);
    const words = said.map(bareWord);
    return { said, words, forms: words.map(nameOf) };
  });

function capitalsIn(sentences: readonly Sentence[]): Capitals {
  let [inner, capital] = [0, 0];
  for (const { forms } of sentences)
    for (const form of forms.slice(1)) {
      // English writes "I" with a capital everywhere.
      if (!/\p{L}/u.test(form) || /^I\b/u.test(form)) continue;
      inner++;
      if (isCapital(form)) capital++;
    }
  if (capital > inner * SHOUTING) return "nothing";
  return capital > inner * CAPITAL_NOUNS ? "nouns" : "names";
}

type Seen = {
  key: string;
  form: string;
  /** Used like the name of a thing. */
  thing: boolean;
  /** Capitalized although no sentence began there. */
  name: boolean;
  /** Inside a sentence, where capital letters say something. */
  inner: boolean;
};
/** The words of a sentence, and pairs of them that form one name. */
function termsIn(
  { said, words, forms }: Sentence,
  { announces, isSmall, saysNothing, stem }: Idiom,
  capitals: Capitals,
): Seen[] {
  /** Any word, as long as it is written like a name. */
  const isPart = (index: number) =>
    index > 0 && isCapital(forms[index]) && !isSmall(forms[index]);
  const isName = (index: number) =>
    isPart(index) && !saysNothing(forms[index], true);
  const isAnnounced = (index: number) =>
    !!announces?.(words[index], words[index - 1], words[index + 1]);
  /** "New York" is a name, though "new" alone is none. */
  const isPair = (index: number) => {
    if (!isPart(index) || !isPart(index - 1)) return false;
    if (capitals === "nothing" || PAUSED.test(said[index - 1])) return false;
    return capitals === "names"
      ? isName(index) || isName(index - 1)
      : isName(index) && isName(index - 1);
  };
  return forms.flatMap((form, index): Seen[] => {
    if (!/\p{L}/u.test(form)) return [];
    const seen = {
      key: stem(form.toLowerCase()),
      form,
      thing: isAnnounced(index),
      name: isName(index),
      inner: index > 0,
    };
    if (!isPair(index)) return [seen];
    // "GitHub Copilot" makes one hashtag rather than two.
    const first = forms[index - 1];
    return [
      seen,
      {
        key: `${stem(first.toLowerCase())} ${seen.key}`,
        form: `${first}${form}`,
        thing: isAnnounced(index - 1),
        name: true,
        inner: true,
      },
    ];
  });
}

type Term = {
  /** Spellings as they were heard, with how often. */
  forms: Map<string, number>;
  count: number;
  windows: Set<number>;
  things: number;
  names: number;
  inner: number;
};
/** A word that tells what something is about. */
export type Topic = {
  /** As it can be written on its own. */
  text: string;
  /** Two words that form one name. */
  isPair: boolean;
  isName: boolean;
  /** How often it is used like the name of a thing, from 0 to 1. */
  named: number;
  /** How often it is said in the whole video. */
  count: number;
  /** In how many stretches of it. */
  windows: number;
};
/** How words are used in a whole video. */
export type Vocabulary = {
  idiom: Idiom;
  /** What capital letters tell in it. */
  capitals: Capitals;
  /** In how many stretches of it somebody says something. */
  windows: number;
  /** What is the same in all forms of the words and names of a text. */
  keysIn(text: string): string[];
  /** What a word is about that is said a few times, if it tells. */
  topicOf(key: string, count: number): Topic | undefined;
};

/** How to write a word on its own that was heard in several forms. */
function bestForm(forms: Term["forms"], { isInflected, singular }: Idiom) {
  const [[form]] = [...forms].sort(
    ([a, often], [b, rarely]) =>
      Number(isInflected(a)) - Number(isInflected(b)) ||
      rarely - often ||
      a.length - b.length,
  );
  return singular(form);
}

const vocabularies = new WeakMap<readonly Cue[], Vocabulary>();
/** Kept while its captions stay. This needs no dictionary and no network. */
export function vocabularyOf(cues: readonly Cue[]): Vocabulary {
  const cached = vocabularies.get(cues);
  if (cached) return cached;
  const idiom = idiomOf(cues);
  const heard = joinSentences(cues).flatMap(({ start, text }) =>
    sentencesIn(text, idiom).map((sentence) => ({
      sentence,
      window: Math.floor(start / WINDOW_SECONDS),
    })),
  );
  const capitals = capitalsIn(heard.map(({ sentence }) => sentence));
  const terms = new Map<string, Term>();
  for (const { sentence, window } of heard)
    for (const seen of termsIn(sentence, idiom, capitals)) {
      const term = terms.get(seen.key) ?? {
        forms: new Map<string, number>(),
        count: 0,
        windows: new Set<number>(),
        things: 0,
        names: 0,
        inner: 0,
      };
      terms.set(seen.key, term);
      term.forms.set(seen.form, (term.forms.get(seen.form) ?? 0) + 1);
      term.count++;
      term.windows.add(window);
      if (seen.thing) term.things++;
      if (seen.name) term.names++;
      if (seen.inner) term.inner++;
    }
  const vocabulary: Vocabulary = {
    idiom,
    capitals,
    windows: new Set(heard.map(({ window }) => window)).size,
    keysIn: (text) =>
      sentencesIn(text, idiom).flatMap((sentence) =>
        termsIn(sentence, idiom, capitals).map(({ key }) => key),
      ),
    topicOf(key, count) {
      const term = terms.get(key);
      if (!term) return;
      const form = bestForm(term.forms, idiom);
      const isPair = key.includes(" ");
      const isName = capitals !== "nothing" && term.names * 2 > term.inner;
      if (idiom.saysNothing(form, isName)) return;
      // "A cup of coffee" is two nouns in a row in German, and no name.
      if (isPair && capitals === "nouns" && term.things && term.count < 2)
        return;
      // Better a topic too few than one that means nothing.
      const known = capitals === "nouns" || !!idiom.announces;
      const things = capitals === "nouns" ? term.names : term.things;
      const isNamed = capitals === "nouns" ? isName : things > 0;
      if (!isName && !isNamed && count <= (known ? 2 : 1)) return;
      if (!isName && idiom.isNoThing(form, { isNamed, count })) return;
      return {
        text: isName ? form : form.toLowerCase(),
        isPair,
        isName,
        named: isNamed ? things / term.count : 0,
        count: term.count,
        windows: term.windows.size,
      };
    },
  };
  vocabularies.set(cues, vocabulary);
  return vocabulary;
}
