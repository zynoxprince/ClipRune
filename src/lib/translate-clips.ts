import { graphemes } from "./caption-layout";
import { hasWords } from "./caption-languages";
import { translationsOf, withWords } from "./clip-languages";
import type { LanguageName } from "./languages";
import { cleanHashtag, formatHashtags, parseHashtags } from "./post-copy";
import { PROJECT_LIMITS } from "./project-limits";
import { shareOut } from "./share-out";
import { linesOf, type Passage, type Said } from "./translate-captions";
import type { Clip, ClipWords, Cue } from "./types";

/**
 * Whoever translates captions can translate what is written on clips, too. So
 * each title, text and paragraph of a post is handed over like a caption.
 */

type Part = string | number;
/** No caption has an id like that. */
const idOf = ({ id }: Pick<Clip, "id">, ...parts: Part[]) =>
  ["clip", id, ...parts].join(":");
export const isClipLine = ({ id }: Pick<Cue, "id">) => id.startsWith("clip:");

const paragraphsOf = (caption = "") => caption.split(/\r\n?|\n/);
type Line = {
  id: string;
  text: string;
  /** What it says in a language with these words. */
  said: (words: ClipWords) => string | undefined;
};
/** All that says something, as opposed to emoji and numbers. */
function linesOn(clip: Clip): Line[] {
  const { headline = "", texts = [], post } = clip;
  const lines: Line[] = [
    {
      id: idOf(clip, "title"),
      text: headline,
      said: ({ headline }) => headline,
    },
    ...texts.map(({ id, text }): Line => ({
      id: idOf(clip, "text", id),
      text,
      said: ({ texts = {} }) =>
        Object.hasOwn(texts, id) ? texts[id] : undefined,
    })),
    {
      id: idOf(clip, "post", "title"),
      text: post?.title ?? "",
      said: ({ post }) => post?.title,
    },
    ...paragraphsOf(post?.caption).map((text, at): Line => ({
      id: idOf(clip, "post", at),
      text,
      // Somebody may have divided it in another way.
      said: ({ post }) =>
        paragraphsOf(post?.caption)[at]?.trim() || post?.caption,
    })),
    {
      id: idOf(clip, "post", "tags"),
      text: formatHashtags(post?.hashtags ?? []),
      said: ({ post }) => post?.hashtags && formatHashtags(post.hashtags),
    },
  ];
  return lines.filter(hasWords);
}

/**
 * Everything that is written on these clips as captions, which know what they
 * say in other languages. They are there when their clip begins.
 */
export const clipLines = (clips: readonly Clip[]): Cue[] =>
  clips.flatMap((clip) => {
    const { start } = clip;
    const end = Math.min(start + 1, clip.end);
    return linesOn(clip).map(({ id, text, said }): Cue => {
      const translated = translationsOf(clip).flatMap(([language, words]) => {
        const other = said(words);
        return other ? [[language, other] as const] : [];
      });
      return {
        ...{ id, start, end, text },
        ...(translated.length && {
          translated: Object.fromEntries(translated),
        }),
      };
    });
  });
/** Each of them by itself, in one line as translators need them. */
export const linePassages = (lines: readonly Cue[]): Passage[] =>
  lines.map((line) => ({ captions: [line], text: inOneLine(line.text) }));
const inOneLine = (text: string) => linesOf(text).join(" ");
/** What captions say along with this, which is short and comes first. */
export const alongWith = (lines: readonly Cue[], said: Said): Said => ({
  ...said,
  captions: [...lines, ...said.captions],
  passages: [...linePassages(lines), ...said.passages],
});

/** What is seen on the picture of a clip, or goes along with it. */
export const linesOfTexts = (clip: Clip) =>
  clipLines([{ ...clip, post: undefined }]);
export const linesOfPost = (clip: Clip) =>
  clipLines([{ ...clip, headline: undefined, texts: undefined }]);

type Lines = readonly Pick<Cue, "id">[];
/** How much there is to translate, where a whole post counts as one text. */
export function countOf(lines: Lines): { captions: number; texts: number } {
  const written = lines.filter(isClipLine);
  const texts = written.map(({ id }) => id.replace(/(:post):[^:]*$/u, "$1"));
  return {
    captions: lines.length - written.length,
    texts: new Set(texts).size,
  };
}
const counted = (count: number, word: string) =>
  `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
/** The same in words, like "24 captions and 3 texts". */
export function amountOf(lines: Lines): string {
  const { captions, texts } = countOf(lines);
  return [
    ...(captions || !texts ? [counted(captions, "caption")] : []),
    ...(texts ? [counted(texts, "text")] : []),
  ].join(" and ");
}

/** How many of them are done, like "3 of 24 captions". */
export function outOf(done: number, lines: Lines): string {
  const { captions, texts } = countOf(lines);
  // A post is one text with several lines, so there is no word for all of them.
  const all = texts ? `${lines.length}` : counted(captions, "caption");
  return `${done.toLocaleString("en-US")} of ${all}`;
}

/** Machines do not know how long a title can be. */
function within(text: string, most: number): string {
  if (text.length <= most) return text;
  let short = "";
  for (const letter of graphemes(text)) {
    if (short.length + letter.length > most) break;
    short += letter;
  }
  return short.trimEnd();
}
const signsOf = (text: string) => text.replace(/\s/gu, "");
/** What had several lines has them again, although a translator gave one. */
function inRows(text: string, before: string, language: LanguageName): string {
  const rows = linesOf(before);
  if (rows.length < 2 || linesOf(text).length > 1) return text;
  const shared = shareOut(text, rows, language);
  // Where there are too few words for that, it says some of them twice.
  return signsOf(shared.join("")) === signsOf(text) ? shared.join("\n") : text;
}
/** A hashtag may have become several words, and is one again then. */
function tagsFrom(text: string, count: number): string[] {
  const parts = text.split(/[#＃]/u);
  return parseHashtags(
    parts.length === count + 1 ? parts.map(cleanHashtag).join(" ") : text,
  );
}

/** What is written on a clip in a language, if these are its lines in it. */
function wordsFrom(
  clip: Clip,
  lines: ReadonlyMap<string, string>,
  language: LanguageName,
): ClipWords {
  const { texts = [], post } = clip;
  const said = (...parts: Part[]) => lines.get(idOf(clip, ...parts));
  const line = (...parts: Part[]) => {
    const text = said(...parts);
    return text && inOneLine(text);
  };
  const onPicture = texts.flatMap(({ id, text }) => {
    const other = said("text", id);
    if (!other) return [];
    const rows = inRows(other, text, language);
    return [[id, within(rows, PROJECT_LIMITS.textCharacters)] as const];
  });
  const headline = said("title");
  const paragraphs = paragraphsOf(post?.caption).map((text, at) =>
    hasWords({ text }) ? line("post", at) : text,
  );
  const title = line("post", "title");
  const tags = line("post", "tags");
  return {
    headline:
      headline &&
      within(
        inRows(headline, clip.headline ?? "", language),
        PROJECT_LIMITS.headlineCharacters,
      ),
    texts: Object.fromEntries(onPicture),
    post: {
      title: title && within(title, PROJECT_LIMITS.postTitleCharacters),
      // Half of it in another language would be worse than none.
      caption:
        hasWords({ text: post?.caption ?? "" }) && paragraphs.every(isThere)
          ? within(paragraphs.join("\n"), PROJECT_LIMITS.postCaptionCharacters)
          : undefined,
      hashtags: tags ? tagsFrom(tags, post?.hashtags.length ?? 0) : undefined,
    },
  };
}
const isThere = (text: string | undefined) => text !== undefined;

/** Clips with all of these lines in one more language, by their ids. */
export function withTranslatedLines(
  clips: Clip[],
  language: LanguageName,
  lines: ReadonlyMap<string, string>,
): Clip[] {
  const isMeant = (clip: Clip) => linesOn(clip).some(({ id }) => lines.has(id));
  if (!clips.some(isMeant)) return clips;
  return clips.map((clip) =>
    isMeant(clip)
      ? withWords(clip, wordsFrom(clip, lines, language), language)
      : clip,
  );
}
