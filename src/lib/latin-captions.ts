import type { Captions } from "./correct-captions";
import { isKeyword, normalizeToken } from "./emphasis";
import { hasHindiLetters } from "./hindi";
import { inLatinLetters } from "./hinglish";
import { PROJECT_LIMITS } from "./project-limits";
import { ENDS_SENTENCE, isPunctuated, wordsOf } from "./sentences";
import type { SpeechChunk } from "./transcript";
import type { Clip, Cue, Project, SoundSettings, Word } from "./types";
import { spread } from "./word-times";

/**
 * Writes captions with Latin letters where they have Hindi ones, along with
 * all that was made from them. Words keep their times and those who say them.
 */

/** What a project can hold of what a caption highlights, and of a word. */
const [MOST_KEYWORDS, KEYWORD_LETTERS, WORD_LETTERS] = [4, 60, 100];
/** A sentence that goes on after three dots is no new one. */
const TRAILS_OFF = /(?:…|\.\s*\.)["'”’»)\]]*\s*$/u;
/** The first word of a text or, after some other sign, of a sentence in it. */
const BEGINNINGS =
  /(^|(?<![.…]\s*)[.!?]["'”’»)\]]*\s+)([^\p{L}\p{N}]*)([\p{L}\p{M}\p{N}'’-]+)/gu;
const LINES = new RegExp(BEGINNINGS.source, "gmu");
/** Hindi has no capitals, but Latin letters do where a sentence begins. */
const withCapitals = (text: string, begins = true, places = BEGINNINGS) =>
  text.replace(
    places,
    (all, before: string, signs: string, word: string, at: number) =>
      (!at && !before && !begins) || word !== word.toLowerCase()
        ? all
        : before + signs + word[0].toUpperCase() + word.slice(1),
  );

type Said = { text: string; speaker?: number };
/** What is said one after the other, such as captions or words. */
function converted<T extends Said>(
  said: readonly T[],
  hasSentences: boolean,
): string[] {
  if (!said.some(({ text }) => hasHindiLetters(text)))
    return said.map(({ text }) => text);
  let last: Said | undefined;
  return said.map((item) => {
    const begins =
      !last ||
      last.speaker !== item.speaker ||
      (ENDS_SENTENCE.test(last.text) && !TRAILS_OFF.test(last.text));
    last = item;
    const text = inLatinLetters(item.text);
    return text !== item.text && hasSentences
      ? withCapitals(text, begins)
      : text;
  });
}
/** The same words of a caption, which can be more of them now. */
const latinKeywords = (cue: Cue) =>
  [
    ...new Set(
      wordsOf(cue.text)
        .filter((word) => isKeyword(cue, word))
        .flatMap((word) => wordsOf(inLatinLetters(word)).map(normalizeToken)),
    ),
  ]
    .filter((word) => word && word.length <= KEYWORD_LETTERS)
    .slice(0, MOST_KEYWORDS);

/** Captions, and the words behind them. */
export function latinCaptions({ cues, words }: Captions): Captions {
  const hasSentences = isPunctuated(cues);
  const texts = converted(cues, hasSentences);
  const spoken = words && converted(words, hasSentences);
  return {
    cues: cues.map((cue, at): Cue => {
      if (texts[at] === cue.text) return cue;
      return {
        ...cue,
        text: texts[at].slice(0, PROJECT_LIMITS.captionCharacters),
        ...(cue.keywords && { keywords: latinKeywords(cue) }),
      };
    }),
    ...(words && {
      words: words.flatMap((word, at): Word | Word[] => {
        const text = spoken![at];
        if (text === word.text) return word;
        // "New York" is a single word in Hindi.
        const parts = wordsOf(text).map((part) => part.slice(0, WORD_LETTERS));
        return spread(word.start, word.end, parts).map(([start, end], at) => ({
          ...{ ...word, start, end, text: parts[at] },
        }));
      }),
    }),
  };
}

/** What a speech model has just heard, before it is made into captions. */
export function latinSpeech<
  T extends { chunks: SpeechChunk[]; words?: Word[] },
>(heard: T): T {
  const write = <T extends Said>(said: T[]) => {
    const texts = converted(said, false);
    return said.map((item, at) => ({ ...item, text: texts[at] }));
  };
  const { chunks, words } = heard;
  return {
    ...heard,
    chunks: write(chunks),
    ...(words && { words: write(words) }),
  };
}

/** A text to compare such captions with, where a paragraph is a new sentence. */
export const latinScript = (text: string): string =>
  text
    .split(/(\n\s*\n)/)
    .map((part) => withCapitals(inLatinLetters(part)))
    .join("");

/** What somebody has translated into Hindi, with a capital where it began. */
export const latinTranslation = (hindi: string, original: string): string =>
  withCapitals(inLatinLetters(hindi), !/^\P{L}*\p{Ll}/u.test(original));

/** A title, or a line of a post. Only hashtags begin with a small letter. */
export const latinLine = (text: string): string =>
  text.startsWith("#") ? rewrite(text, Infinity) : latinText(text, Infinity);

/** Changes a text only if it has something in Hindi letters. */
const rewrite = (
  text: string,
  limit: number,
  polish = (latin: string) => latin,
) =>
  hasHindiLetters(text)
    ? polish(inLatinLetters(text)).slice(0, limit).trimEnd()
    : text;
/** A title, or something else that is no part of what is said. */
const latinText = (text: string, limit: number) =>
  rewrite(text, limit, (latin) => withCapitals(latin, true, LINES));
const latinName = (name: string) =>
  rewrite(name, PROJECT_LIMITS.speakerNameCharacters, (latin) =>
    latin.replace(/(?<![\p{L}\p{M}\p{N}'’])\p{Ll}/gu, (letter) =>
      letter.toUpperCase(),
    ),
  );
/** They have neither spaces nor other signs. */
const latinTag = (tag: string) =>
  rewrite(tag, Infinity, (latin) => latin.replace(/[^\p{L}\p{M}\p{N}_]/gu, ""));
/** Whatever nobody should hear is looked for in both letters from then on. */
function latinBleeps({ bleepList = [] }: Partial<SoundSettings>) {
  const latin = bleepList
    .filter(hasHindiLetters)
    .map((word) => inLatinLetters(word))
    .filter((word) => word.length <= PROJECT_LIMITS.bleepWordCharacters);
  return latin.length
    ? {
        bleepList: [...new Set([...bleepList, ...latin])].slice(
          0,
          PROJECT_LIMITS.bleepWords,
        ),
      }
    : {};
}

/** Titles and posts are made from captions, and follow them. */
export function latinClip(clip: Clip): Clip {
  const { title, headline, hook, post, appearance } = clip;
  const next: Clip = {
    ...clip,
    title: latinText(title, PROJECT_LIMITS.clipTitleCharacters),
    ...(headline && {
      headline: latinText(headline, PROJECT_LIMITS.headlineCharacters),
    }),
    ...(hook && { hook: latinText(hook, Infinity) }),
    ...(post && {
      post: {
        title: latinText(post.title, PROJECT_LIMITS.postTitleCharacters),
        caption: latinText(post.caption, PROJECT_LIMITS.postCaptionCharacters),
        hashtags: [...new Set(post.hashtags.map(latinTag))],
      },
    }),
    ...(appearance && {
      appearance: { ...appearance, ...latinBleeps(appearance) },
    }),
  };
  return JSON.stringify(next) === JSON.stringify(clip) ? clip : next;
}

/**
 * What changes in a project whose captions are written in Latin letters.
 * Texts that somebody has put on the picture stay the way they are.
 */
export function inLatin(project: Project): Captions & Partial<Project> {
  const { cues, words, chapters, clips, speakers, bleeps } = project;
  return {
    ...latinCaptions({ cues, words }),
    clips: clips.map(latinClip),
    ...(chapters && {
      chapters: chapters.map((chapter) => ({
        ...chapter,
        title: latinText(chapter.title, PROJECT_LIMITS.chapterTitleCharacters),
      })),
    }),
    ...(speakers && {
      speakers: speakers.map((speaker) => ({
        ...speaker,
        ...(speaker.name && { name: latinName(speaker.name) }),
      })),
    }),
    ...(bleeps && {
      bleeps: bleeps.map((bleep) => ({
        ...bleep,
        ...(bleep.text && {
          text: rewrite(bleep.text, PROJECT_LIMITS.bleepTextCharacters),
        }),
      })),
    }),
    ...latinBleeps(project),
  };
}
