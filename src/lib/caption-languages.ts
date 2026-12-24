import { languageLabel, type LanguageName } from "./languages";
import { shareOut } from "./share-out";
import type { CaptionLanguage, Cue, Project, VisualSettings } from "./types";

/**
 * Captions can say the same in several languages. The words that were said stay
 * their text; all the others are kept with them, wherever they go.
 */

/** What captions are called in a language, or in the one of those who talk. */
export const nameOfLanguage = (language: CaptionLanguage) =>
  language === "original" ? "As it was said" : languageLabel(language);

type Original = { cue: Cue; language: LanguageName };
const originals = new WeakMap<Cue, Original>();
/** What a caption is a translation of, unless it says what was said itself. */
export const translationOf = (cue: Cue): Original | undefined =>
  originals.get(cue);

const others = new WeakMap<Cue, Map<LanguageName, Cue>>();
/** A caption in some language, or as it was said where nobody has that. */
export function cueIn(cue: Cue, language?: LanguageName): Cue {
  const text = language && cue.translated?.[language];
  if (!text) return cue;
  let known = others.get(cue);
  if (!known) others.set(cue, (known = new Map()));
  let other = known.get(language);
  if (!other) {
    // Words that are stressed in one language are none in the other.
    known.set(language, (other = { ...cue, text, keywords: undefined }));
    originals.set(other, { cue, language });
  }
  return other;
}
const lists = new WeakMap<readonly Cue[], Map<LanguageName, Cue[]>>();
/** All captions in some language. It stays the same list for the same ones. */
export function cuesIn(cues: Cue[], language?: LanguageName): Cue[] {
  if (!language) return cues;
  let known = lists.get(cues);
  if (!known) lists.set(cues, (known = new Map()));
  let list = known.get(language);
  if (!list)
    known.set(language, (list = cues.map((cue) => cueIn(cue, language))));
  return list;
}

const found = new WeakMap<readonly Cue[], LanguageName[]>();
/** The languages that at least one of the captions has been translated into. */
export function languagesOf(cues: readonly Cue[]): readonly LanguageName[] {
  let languages = found.get(cues);
  if (!languages) {
    const all = new Set<string>();
    for (const { translated } of cues)
      for (const language in translated) all.add(language);
    found.set(cues, (languages = [...all].sort() as LanguageName[]));
  }
  return languages;
}

type Choice = Partial<
  Pick<VisualSettings, "captionLanguage" | "captionSecond">
>;
type Captions = Pick<Project, "cues"> & Choice;
/** A project whose captions are in a language that nobody speaks in it. */
export type InLanguage<Captioned> = Captioned & { language?: LanguageName };

/** The same project with its captions in one of their languages. */
export function inLanguage<Captioned extends Pick<Project, "cues">>(
  project: Captioned,
  language: CaptionLanguage = "original",
): InLanguage<Captioned> {
  const { cues } = project;
  return language === "original" || !languagesOf(cues).includes(language)
    ? project
    : { ...project, cues: cuesIn(cues, language), language };
}
/** The same with what its captions say first of all. */
export const asWritten = <Captioned extends Captions>(project: Captioned) =>
  inLanguage(project, project.captionLanguage);

/** The language that is seen below the captions, if there is any. */
export function secondLanguage({
  cues,
  captionLanguage = "original",
  captionSecond = "none",
}: Captions): CaptionLanguage | undefined {
  if (captionSecond === "none" || captionSecond === captionLanguage) return;
  const known = languagesOf(cues);
  // Below what was said, it would only be the same once more.
  if (captionSecond === "original")
    return captionLanguage !== "original" && known.includes(captionLanguage)
      ? captionSecond
      : undefined;
  return known.includes(captionSecond) ? captionSecond : undefined;
}
/** Whether anything is seen that is not what was said. */
export const isTranslated = (project: Captions): boolean =>
  !!asWritten(project).language || !!secondLanguage(project);

/** Every language that somebody can see in the project or in one of its clips. */
export function languagesInUse(
  project: Choice & Pick<Project, "clips">,
): LanguageName[] {
  const used = new Set<string | undefined>();
  for (const { captionLanguage, captionSecond } of [
    project,
    ...project.clips.map(({ appearance }) => appearance ?? {}),
  ])
    used.add(captionLanguage).add(captionSecond);
  return [...used].filter(
    (language): language is LanguageName =>
      !!language && language !== "original" && language !== "none",
  );
}

/** Captions with what they say in another language, by their ids. */
export function withTranslation(
  cues: readonly Cue[],
  language: LanguageName,
  texts: ReadonlyMap<string, string>,
): Cue[] {
  return cues.map((cue) => {
    const text = texts.get(cue.id);
    return text === undefined ? cue : translate(cue, language, text);
  });
}
/** One of them; nothing but spaces stands for no translation at all. */
export function translate(cue: Cue, language: LanguageName, text: string): Cue {
  const { translated, ...rest } = cue;
  const { [language]: before, ...left } = translated ?? {};
  if (text === before || (before === undefined && !text.trim())) return cue;
  const next = text.trim() ? { ...translated, [language]: text } : left;
  return Object.keys(next).length ? { ...rest, translated: next } : rest;
}
export const withoutLanguage = (
  cues: readonly Cue[],
  language: LanguageName,
): Cue[] => cues.map((cue) => translate(cue, language, ""));

/** Everything that a caption says in other languages. */
const translationsOf = ({ translated }: Pick<Cue, "translated">) =>
  Object.entries(translated ?? {}) as [LanguageName, string][];
/** The same caption with each of these said in another way. */
export const mapTranslations = (
  cue: Cue,
  change: (text: string, language: LanguageName) => string,
): Cue =>
  translationsOf(cue).reduce(
    (cue, [language, text]) => translate(cue, language, change(text, language)),
    cue,
  );
/** What the parts of a caption say in its other languages. */
export function translationsOfParts(
  cue: Pick<Cue, "translated">,
  parts: readonly string[],
): Pick<Cue, "translated">[] {
  const shares = translationsOf(cue).map(([language, text]) => ({
    language,
    texts: shareOut(text, parts, language),
  }));
  return parts.map((_, at) =>
    shares.length
      ? {
          translated: Object.fromEntries(
            shares.map(({ language, texts }) => [language, texts[at]]),
          ),
        }
      : {},
  );
}

/** Numbers, notes and pictures are the same in every language. */
export const hasWords = ({ text }: Pick<Cue, "text">) => /\p{L}/u.test(text);
/** The captions that say something, but not in this language. */
export const untranslated = (cues: readonly Cue[], language: LanguageName) =>
  cues.filter((cue) => hasWords(cue) && !cue.translated?.[language]);
