import { asClipSays, clipCues, type Subtitled } from "./clip-subtitles";
import { idiomOf, type Idiom } from "./idiom";
import { bareWord, joinSentences, spokenSentences, wordsOf } from "./sentences";
import type { Clip, Cue } from "./types";

/** Few and fitting beats many. */
const TAGS = 5;
/** Beyond this many, only words that matter more than once are worth a tag. */
const SURE_TAGS = 3;
const LONGEST_WORD = 30;
/** Long enough to hold one topic. */
const WINDOW_SECONDS = 45;

/** Above this share, capital letters are a matter of style. */
const SHOUTING = 0.45;
/** Above this share, a language like German capitalizes all of its nouns. */
const CAPITAL_NOUNS = 0.15;

/** What is said after one of these has nothing to do with the word before. */
const PAUSED = /[,;:!?…–—)\]»”"]$/u;

const isCapital = (word: string) => /^\p{Lu}/u.test(word);
const isAcronym = (word: string) => /^\p{Lu}[\p{Lu}\p{N}]+$/u.test(word);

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
type Vocabulary = {
  terms: Map<string, Term>;
  windows: number;
  idiom: Idiom;
  capitals: Capitals;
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
/** How words are used in the whole video; kept while its captions stay. */
function vocabularyOf(cues: readonly Cue[]): Vocabulary {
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
  const windows = new Set(heard.map(({ window }) => window)).size;
  const vocabulary: Vocabulary = { terms, windows, idiom, capitals };
  vocabularies.set(cues, vocabulary);
  return vocabulary;
}

/**
 * The words that say best what a clip is about, without a "#". This goes by
 * how words are used in the video, so it needs no dictionary and no network.
 */
export function topicTags(
  project: Subtitled,
  clip: Clip,
  title = clip.title,
): string[] {
  const { terms, windows, idiom, capitals } = vocabularyOf(
    asClipSays(project, clip).cues,
  );
  const keysIn = (text: string) =>
    sentencesIn(text, idiom).flatMap((sentence) =>
      termsIn(sentence, idiom, capitals).map(({ key }) => key),
    );
  const here = new Map<string, number>();
  for (const { text } of joinSentences(clipCues(project, clip)))
    for (const key of keysIn(text)) here.set(key, (here.get(key) ?? 0) + 1);
  const inTitle = new Set(keysIn(title));

  const ranked = [...here].flatMap(([key, count]) => {
    const term = terms.get(key);
    if (!term) return [];
    const form = bestForm(term.forms, idiom);
    const pair = key.includes(" ");
    const name = capitals !== "nothing" && term.names * 2 > term.inner;
    const letters = Array.from(form).length;
    const shortest =
      name && isAcronym(form) ? 2 : /\p{ASCII}/u.test(form) ? 4 : 3;
    if (
      idiom.saysNothing(form, name) ||
      letters < shortest ||
      letters > LONGEST_WORD
    )
      return [];
    // "A cup of coffee" is two nouns in a row in German, and no name.
    if (pair && capitals === "nouns" && term.things && term.count < 2)
      return [];
    // Better a hashtag too few than one that means nothing.
    const known = capitals === "nouns" || !!idiom.announces;
    const thing = capitals === "nouns" ? name : term.things > 0;
    if (!name && !thing && count <= (known ? 2 : 1)) return [];
    if (!name && idiom.isNoThing(form, { isNamed: thing, count })) return [];
    const rarity =
      windows > 1
        ? Math.log((windows + 1) / (term.windows.size + 0.5)) /
          Math.log((windows + 1) / 1.5)
        : 1;
    const value =
      (1 + Math.log(count)) *
      (1 + Math.log(term.count) / 4) *
      (pair ? 2.2 : name ? 1.6 : thing ? 1.3 : 1) *
      (inTitle.has(key) ? 1.4 : 1) *
      (1 + Math.min(letters, 12) / 60) *
      // Glue words of other languages are only known by being everywhere.
      (known || name ? 0.7 + 0.3 * rarity : rarity);
    const sure =
      (name && capitals === "names") || count > 1 || inTitle.has(key);
    return [{ key, tag: name ? form : form.toLowerCase(), value, sure }];
  });
  ranked.sort((a, b) => b.value - a.value);

  const tags: string[] = [];
  const taken = new Set<string>();
  for (const { key, tag, sure } of ranked) {
    // The parts of a name that was taken already add nothing.
    if (taken.has(key) || (tags.length >= SURE_TAGS && !sure)) continue;
    key.split(" ").forEach((part) => taken.add(part));
    tags.push(tag);
    if (tags.length === TAGS) break;
  }
  return tags;
}
