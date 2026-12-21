import { graphemes } from "./caption-layout";
import { clipCues } from "./clip-subtitles";
import { isStopWord } from "./emphasis";
import { joinSentences, spokenSentences, wordsOf } from "./sentences";
import type { Clip, Cue, Project } from "./types";

/** Few and fitting beats many. */
const TAGS = 5;
/** Beyond this many, only words that matter more than once are worth a tag. */
const SURE_TAGS = 3;
const LONGEST_WORD = 30;
/** Long enough to hold one topic. */
const WINDOW_SECONDS = 45;

/** Words that name no topic, though they are not mere glue either. */
const VAGUE = new Set(
  `able add added almost already always anyone anything around ask asked away awful back bad beautiful become begin believe better big biggest bit bring call called came care certain change cheap clear come comes coming common couple corner course crazy cut dangerous day days deal decide deep different done dumb easiest easy end enough entire ever every everybody everyone everything exactly example expensive fact fake far fast faster fastest feel feels felt few final find first five forget forever forty found four full fun gave give given gives giving gone good great guess guy guys half happen happened happens hard harder hardest head hear heard heavy hello help here high hold honest honestly hope hour hours huge hundred idea important impossible insane instantly instead keep kept kind knew known large last later learn learned least leave left less let life line listen little live long longer look looked looking looks lose lost love mad made main make makes making massive matter maybe mean means meant mind minute minutes moment month months morning move name need needed needs never new next nice night nine nobody none normal nothing number okay old ones open part pay people percent perfect person pick piece place play please plus point possible powerful pretty probably problem proven public put question quick quit quite reach read ready real reason remember rest rich right run said same saw say saying says second seconds see seem seems seen sense set seven short side similar simple simply since single six slow small smaller somebody someone something sometimes somewhere soon sort sound sounds special spend spent stand start started starts stay step still stop stopped stories story strange strong stuff stupid sudden suddenly super sure take taken takes taking talk talked talking team tell telling ten terms thank thanks think thinking third thought thousand three time times today together told tomorrow tonight took top topic total tried true truth try trying turn turned twelve twenty twice two type understand unless used using usually video wait walk walked wanna want wanted wants watch weak week weeks welcome went whatever whole win wish won wonder word words work worked working works world worry worse worst worth write writes wrong wrote yeah year years yes yesterday yet young`.split(
    " ",
  ),
);
/** After one of these, a language with articles names a thing. */
const ARTICLES = [
  // English comes first; its words are known better than the others'.
  "a an the my your our his her their this these those each every some any",
  "el la los las un una unos unas mi tu su sus este esta", // Spanish
  "o a os as um uma uns umas meu minha seu sua esse essa", // Portuguese
  "le la les un une des du mon ma mes ton ta son sa ce cette ces", // French
  "il lo la gli le un uno una mio mia questo questa", // Italian
  "der die das den dem ein eine einen einem einer mein meine", // German
  "de het een mijn jouw deze dit", // Dutch
].map((words) => new Set(words.split(" ")));
/** English names a thing after these, too. */
const BEFORE_A_THING =
  /^(?:of|about|for|with|without|no|more|own|first|new|good|great|best|\d[\d.,]*|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|thousand|million)$/u;
const ENGLISH_SHARE = 0.25;
const ARTICLE_SHARE = 0.05;
/** Above this share, capital letters are a matter of style. */
const SHOUTING = 0.45;
/** Above this share, a language like German capitalizes all of its nouns. */
const CAPITAL_NOUNS = 0.15;

/** "Customers" and "customer" as the same word, roughly. */
export const stem = (word: string) =>
  word.length > 4 ? word.replace(/(?:ing|ers?|ed|es|s|ly)$/u, "") : word;
const bare = (token: string) =>
  token
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, "")
    .replace(/['’]s$/u, "");
const isCapital = (word: string) => /^\p{Lu}/u.test(word);
const isAcronym = (word: string) => /^\p{Lu}[\p{Lu}\p{N}]+$/u.test(word);
const saysNothing = (word: string) =>
  isStopWord(word) || VAGUE.has(word.toLowerCase());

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
/** Tells from the word before whether a thing is named next. */
type Grammar = (before: string) => boolean;
/** The words of a text, and pairs of them that form one name. */
function termsIn(text: string, announces?: Grammar): Seen[] {
  return spokenSentences(text).flatMap((sentence) => {
    const words = wordsOf(sentence).map(bare);
    return words.flatMap((form, index): Seen[] => {
      if (!/\p{L}/u.test(form)) return [];
      const inner = index > 0;
      const name = inner && isCapital(form) && !saysNothing(form);
      const seen = {
        key: stem(form.toLowerCase()),
        form,
        thing: inner && !!announces?.(words[index - 1].toLowerCase()),
        name,
        inner,
      };
      const first = words[index - 1];
      // "GitHub Copilot" makes one hashtag rather than two.
      return name && index > 1 && isCapital(first) && !saysNothing(first)
        ? [
            seen,
            {
              ...seen,
              key: `${stem(first.toLowerCase())} ${seen.key}`,
              form: `${first}${form}`,
            },
          ]
        : [seen];
    });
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
  english: boolean;
  /** Unset for languages without articles, or with ones not known here. */
  announces?: Grammar;
  /** What capital letters tell here. */
  capitals: "nothing" | "names" | "nouns";
};

function grammarOf(words: readonly string[]) {
  const share = (matches: (word: string) => boolean) =>
    words.filter(matches).length / words.length;
  const english = share(isStopWord) > ENGLISH_SHARE;
  const [articles, frequency] = ARTICLES.slice(1)
    .map((set) => [set, share((word) => set.has(word))] as const)
    .sort((a, b) => b[1] - a[1])[0];
  const announces: Grammar | undefined = english
    ? (before) => ARTICLES[0].has(before) || BEFORE_A_THING.test(before)
    : frequency > ARTICLE_SHARE
      ? (before) => articles.has(before)
      : undefined;
  return { english, announces };
}

const vocabularies = new WeakMap<readonly Cue[], Vocabulary>();
/** How words are used in the whole video; kept while its captions stay. */
function vocabularyOf(cues: readonly Cue[]): Vocabulary {
  const cached = vocabularies.get(cues);
  if (cached) return cached;
  const { english, announces } = grammarOf(
    cues.flatMap((cue) => wordsOf(cue.text).map((w) => bare(w).toLowerCase())),
  );
  const terms = new Map<string, Term>();
  const windows = new Set<number>();
  let inner = 0;
  let capital = 0;
  for (const cue of joinSentences(cues)) {
    const window = Math.floor(cue.start / WINDOW_SECONDS);
    windows.add(window);
    for (const seen of termsIn(cue.text, announces)) {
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
      // English writes "I" with a capital everywhere.
      if (!seen.inner || /^I\b/u.test(seen.form)) continue;
      inner++;
      if (isCapital(seen.form)) capital++;
    }
  }
  const vocabulary: Vocabulary = {
    terms,
    windows: windows.size,
    english,
    announces,
    capitals:
      capital > inner * SHOUTING
        ? "nothing"
        : capital > inner * CAPITAL_NOUNS
          ? "nouns"
          : "names",
  };
  vocabularies.set(cues, vocabulary);
  return vocabulary;
}

/**
 * The words that say best what a clip is about, without a "#". This goes by
 * how words are used in the video, so it needs no dictionary and no network.
 */
export function topicTags(
  project: Pick<Project, "cues" | "words">,
  clip: Clip,
  title = clip.title,
): string[] {
  const { terms, windows, english, announces, capitals } = vocabularyOf(
    project.cues,
  );
  const here = new Map<string, number>();
  for (const cue of joinSentences(clipCues(project, clip)))
    for (const { key } of termsIn(cue.text))
      here.set(key, (here.get(key) ?? 0) + 1);
  const inTitle = new Set(termsIn(title).map(({ key }) => key));

  const ranked = [...here].flatMap(([key, count]) => {
    const term = terms.get(key);
    if (!term) return [];
    const [form] = [...term.forms].sort(
      (a, b) => b[1] - a[1] || a[0].length - b[0].length,
    )[0];
    const pair = key.includes(" ");
    const name = capitals !== "nothing" && term.names * 2 > term.inner;
    const letters = graphemes(form).length;
    const shortest =
      name && isAcronym(form) ? 2 : /\p{ASCII}/u.test(form) ? 4 : 3;
    if (saysNothing(form) || letters < shortest || letters > LONGEST_WORD)
      return [];
    // Better a hashtag too few than one that means nothing.
    const known = capitals === "nouns" || !!announces;
    const thing = capitals === "nouns" ? name : term.things > 0;
    if (!name && !thing && count <= (known ? 2 : 1)) return [];
    if (english && !name && count < 2 && /(?:ly|ing|ed)$/u.test(form))
      return [];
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
    const sure = name || count > 1 || inTitle.has(key);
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
