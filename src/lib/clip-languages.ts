import { projectForClip } from "./appearance";
import { languagesOf } from "./caption-languages";
import type { LanguageName } from "./languages";
import { isEmptyPost, NO_POST } from "./post-copy";
import { PROJECT_LIMITS } from "./project-limits";
import type {
  CaptionLanguage,
  Clip,
  ClipWords,
  PostCopy,
  Project,
} from "./types";

/**
 * Titles, texts on the picture and posts can say the same in several languages,
 * like captions. What a clip was made with stays where it is, and all the others
 * are kept with it. Whatever nobody has translated is seen as it was written.
 */

/** The language in which a clip is seen, if it is not the one spoken in it. */
export function shownLanguage(
  project: Partial<Pick<Project, "captionLanguage">>,
  clip?: Pick<Clip, "appearance">,
): LanguageName | undefined {
  const { captionLanguage = "original" } = projectForClip(project, clip);
  return captionLanguage === "original" ? undefined : captionLanguage;
}

/** A clip whose words are all in one language, with nothing below them. */
export const clipInLanguage = <Shown extends Pick<Clip, "appearance">>(
  clip: Shown,
  language: CaptionLanguage,
): Shown => ({
  ...clip,
  appearance: {
    ...clip.appearance,
    captionLanguage: language,
    captionSecond: "none",
  },
});
/** Whether captions of a clip say something in a language. */
export const isSaidIn = (
  { cues }: Pick<Project, "cues">,
  { start, end }: Pick<Clip, "start" | "end">,
  language: CaptionLanguage,
): boolean =>
  cues.some(
    (cue) =>
      cue.start < end &&
      cue.end > start &&
      (language === "original" ? cue.text.trim() : cue.translated?.[language]),
  );
/** The language in which a clip is seen, or the only one that it has words in. */
export function draftLanguage(
  project: Partial<Pick<Project, "captionLanguage">> & Pick<Project, "cues">,
  clip: Pick<Clip, "appearance" | "start" | "end">,
): CaptionLanguage {
  const language = shownLanguage(project, clip);
  return language && isSaidIn(project, clip, language) ? language : "original";
}
/** The post that somebody has written in this very language. */
export const postIn = (
  clip: Pick<Clip, "post" | "translated">,
  language: CaptionLanguage,
): Partial<PostCopy> | undefined =>
  language === "original" ? clip.post : clip.translated?.[language]?.post;

const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

type Written = Partial<
  Pick<Clip, "headline" | "texts" | "post" | "translated">
>;
function translatedTo<Shown extends Written>(
  clip: Shown,
  { headline, texts, post }: ClipWords,
): Shown {
  return {
    ...clip,
    ...(headline && { headline }),
    ...(texts && {
      texts: clip.texts?.map((item) => {
        const text = own(texts, item.id);
        return text ? { ...item, text } : item;
      }),
    }),
    ...(post && { post: { ...NO_POST, ...clip.post, ...post } }),
    // It has no other language than the one it is in now.
    translated: undefined,
  };
}
const others = new WeakMap<Written, Map<LanguageName, Written>>();
/**
 * A clip with everything that is written on it in some language, or as it was
 * written where nobody has that. It stays the same one for the same clip.
 */
export function clipIn<Shown extends Written>(
  clip: Shown,
  language: CaptionLanguage = "original",
): Shown {
  if (language === "original") return clip;
  const words = clip.translated?.[language];
  if (!words) return clip;
  let known = others.get(clip);
  if (!known) others.set(clip, (known = new Map()));
  let other = known.get(language) as Shown | undefined;
  if (!other) known.set(language, (other = translatedTo(clip, words)));
  return other;
}

/** Without anything that says nothing, or nothing at all if that is all. */
function tidied({ headline, texts, post }: ClipWords): ClipWords | undefined {
  const said = Object.entries(texts ?? {}).filter(([, text]) => text.trim());
  const { title, caption, hashtags } = post ?? {};
  const copy: Partial<PostCopy> = {
    ...(title?.trim() && { title }),
    ...(caption?.trim() && { caption }),
    ...(hashtags?.length && { hashtags }),
  };
  const words: ClipWords = {
    ...(headline?.trim() && { headline }),
    ...(said.length && { texts: Object.fromEntries(said) }),
    ...(Object.keys(copy).length && { post: copy }),
  };
  return Object.keys(words).length ? words : undefined;
}
/** A clip with exactly these words in a language, and with all its others. */
function withOnly(
  clip: Clip,
  language: LanguageName,
  words: ClipWords | undefined,
): Clip {
  const { translated, ...rest } = clip;
  if (words)
    return { ...rest, translated: { ...translated, [language]: words } };
  const left = Object.entries(translated ?? {}).filter(
    ([other]) => other !== language,
  );
  return left.length ? { ...rest, translated: Object.fromEntries(left) } : rest;
}
function withOriginal(clip: Clip, { headline, texts, post }: ClipWords): Clip {
  const copy = post && { ...NO_POST, ...clip.post, ...post };
  return {
    ...clip,
    ...(headline !== undefined && { headline: headline || undefined }),
    ...(texts && {
      texts: clip.texts?.map((item) => {
        const text = own(texts, item.id);
        return text === undefined ? item : { ...item, text };
      }),
    }),
    ...(copy && { post: isEmptyPost(copy) ? undefined : copy }),
  };
}
/**
 * A clip on which something else is written, in one of its languages or as it
 * was made. In other languages, nothing stands for what was written first.
 */
export function withWords(
  clip: Clip,
  { headline, texts, post }: ClipWords,
  language: CaptionLanguage = "original",
): Clip {
  if (language === "original")
    return withOriginal(clip, { headline, texts, post });
  const before = clip.translated?.[language];
  const copy = Object.entries(post ?? {}).filter(
    ([, part]) => part !== undefined,
  );
  return withOnly(
    clip,
    language,
    tidied({
      headline: headline ?? before?.headline,
      texts: { ...before?.texts, ...texts },
      post: { ...before?.post, ...Object.fromEntries(copy) },
    }),
  );
}

/** Everything that was written on a clip first. */
export const wordsOf = ({ headline, texts, post }: Written): ClipWords => ({
  ...(headline && { headline }),
  ...(texts && {
    texts: Object.fromEntries(texts.map(({ id, text }) => [id, text])),
  }),
  ...(post && !isEmptyPost(post) && { post }),
});
/** Everything on it in other languages. */
export const translationsOf = ({ translated }: Written) =>
  Object.entries(translated ?? {}) as [LanguageName, ClipWords][];

/** What changes in words, wherever they are. */
type Rewriting = {
  text: (text: string, limit: number) => string;
  tag: (tag: string) => string;
};
const rewritten = (
  { headline, texts, post }: ClipWords,
  { text, tag }: Rewriting,
): ClipWords => ({
  ...(headline && {
    headline: text(headline, PROJECT_LIMITS.headlineCharacters),
  }),
  ...(texts && {
    texts: Object.fromEntries(
      Object.entries(texts).map(([id, words]) => [
        id,
        text(words, PROJECT_LIMITS.textCharacters),
      ]),
    ),
  }),
  ...(post && {
    post: {
      ...post,
      ...(post.title && {
        title: text(post.title, PROJECT_LIMITS.postTitleCharacters),
      }),
      ...(post.caption && {
        caption: text(post.caption, PROJECT_LIMITS.postCaptionCharacters),
      }),
      ...(post.hashtags && { hashtags: post.hashtags.map(tag) }),
    },
  }),
});
/** A clip with everything on it written in another way, in all languages. */
export const rewriteClip = (clip: Clip, change: Rewriting): Clip => ({
  ...withWords(clip, rewritten(wordsOf(clip), change)),
  ...(clip.translated && {
    translated: Object.fromEntries(
      translationsOf(clip).map(([language, words]) => [
        language,
        rewritten(words, change),
      ]),
    ),
  }),
});

/**
 * A clip whose texts say what they said on another one, in all its languages.
 * Their ids there lead to the ones that they have here.
 */
export const withTextsFrom = (
  clip: Clip,
  from: Written,
  ids: ReadonlyMap<string, string>,
): Clip =>
  translationsOf(from).reduce((next, [language, { texts = {} }]) => {
    const taken = Object.entries(texts).flatMap(([id, text]) => {
      const own = ids.get(id);
      return own === undefined ? [] : [[own, text] as const];
    });
    return taken.length
      ? withWords(next, { texts: Object.fromEntries(taken) }, language)
      : next;
  }, clip);
/** A clip without translations of its title and its post. */
export const withTextsOnly = (clip: Clip): Clip =>
  translationsOf(clip).reduce(
    (next, [language, { texts }]) =>
      withOnly(next, language, tidied({ texts })),
    clip,
  );
/** A clip that keeps no translations of texts that are not on it anymore. */
export function withoutLostWords(clip: Clip): Clip {
  const ids = new Set(clip.texts?.map(({ id }) => id));
  return translationsOf(clip).reduce((next, [language, words]) => {
    const all = Object.entries(words.texts ?? {});
    const left = all.filter(([id]) => ids.has(id));
    return left.length === all.length
      ? next
      : withOnly(
          next,
          language,
          tidied({ ...words, texts: Object.fromEntries(left) }),
        );
  }, clip);
}
/** Clips on which nothing is written in a language. */
export const withoutWordsIn = (
  clips: readonly Clip[],
  language: LanguageName,
): Clip[] =>
  clips.map((clip) =>
    clip.translated?.[language] ? withOnly(clip, language, undefined) : clip,
  );

type Clips = readonly Pick<Clip, "translated">[];
const known = new WeakMap<Clips, readonly LanguageName[]>();
/** The languages that something on these clips has been translated into. */
function languagesOn(clips: Clips): readonly LanguageName[] {
  let languages = known.get(clips);
  if (!languages) {
    const all = clips.flatMap((clip) =>
      translationsOf(clip).map(([language]) => language),
    );
    known.set(clips, (languages = [...new Set(all)]));
  }
  return languages;
}
/** Every language that captions or clips have been translated into. */
export const languagesIn = ({
  cues,
  clips = [],
}: {
  cues: Project["cues"];
  clips?: Clips;
}): LanguageName[] =>
  [...new Set([...languagesOf(cues), ...languagesOn(clips)])].sort();
