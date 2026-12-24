import { shownCaption, type Captioned } from "./bleeps";
import {
  asWritten,
  cueIn,
  inLanguage,
  secondLanguage,
  translationOf,
} from "./caption-languages";
import { leftOfTranslation } from "./cut-translations";
import { hesitationsIn } from "./hesitations";
import type { LanguageName } from "./languages";
import { wordsOf } from "./sentences";
import { languagesIn } from "./spoken-language";
import type { Cue, Cut } from "./types";
import { estimatedWordTimes, spokenWords } from "./word-times";

export type CaptionWords = {
  /** Words that are still heard, in caption order, as everybody reads them. */
  tokens: string[];
  /** The same ones without a star in any of them. */
  said: string[];
  /** Seconds per word; null means "estimate from an even split". */
  timings: Array<[number, number]> | null;
  /** True when a cut removed at least one word from this caption. */
  trimmed: boolean;
};

/**
 * The caption as it should read once the clip's cuts are applied. A word that
 * was cut from the audio is dropped from the text too, so a tightened clip
 * never shows an "um" nobody says. Captions without cuts are left untouched.
 */
export function captionWords(
  project: Captioned,
  cue: Cue,
  cuts?: readonly Cut[],
): CaptionWords {
  const all = wordsOf(cue.text);
  const shown = shownCaption(project, cue);
  const whole = {
    said: all,
    tokens: shown === cue.text ? all : wordsOf(shown),
  };
  const isTranslation = !!translationOf(cue);
  // Nobody can tell when words are said that somebody else has translated.
  const spoken = isTranslation ? null : spokenWords(project, cue, all);
  const exact: Array<[number, number]> | null =
    spoken?.map((word) => [word.start, word.end]) ?? null;
  const touching = cuts?.filter(
    (cut) => cut.end > cue.start && cut.start < cue.end,
  );
  if (!cuts || !touching?.length)
    return { ...whole, timings: exact, trimmed: false };
  const left = leftOfTranslation(project, cue, cuts, whole);
  const { said, tokens, times } = left ?? {
    ...{ ...whole, times: exact ?? estimatedWordTimes(cue, all.length) },
  };
  // Captions can be a translation of what is heard.
  const written = hesitationsIn(languagesIn(project.cues ?? [cue]));
  const heard = hesitationsIn(languagesIn(project.words ?? []));
  const removed = (index: number) => {
    const middle = (times[index][0] + times[index][1]) / 2;
    const cut = touching.find((c) => middle >= c.start && middle < c.end);
    if (cut?.kind === "manual" && !isTranslation) return true;
    const filler = written(said[index], said[index - 1]);
    // A corrected caption can hold a real word where a hesitation was heard.
    if (spoken)
      return (
        !!cut && (filler || !heard(spoken[index].text, spoken[index - 1]?.text))
      );
    // Without exact timing an automatic pause cut may land on a real word by
    // estimate alone, so only hesitations are hidden.
    return filler && touching.some((c) => c.kind === "filler");
  };
  const kept = tokens
    .map((text, index) => ({ text, said: said[index], time: times[index] }))
    .filter((_, index) => !removed(index));
  if (!left && kept.length === tokens.length)
    return { ...whole, timings: exact, trimmed: false };
  // "Um, so we…" becomes "So we…" when its capitalized opener is removed.
  if (kept.length && kept[0].said !== all[0] && /^\p{Lu}/u.test(all[0]))
    kept[0] = {
      ...kept[0],
      text: kept[0].text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()),
    };
  return {
    tokens: kept.map((word) => word.text),
    said: kept.map((word) => word.said),
    timings: kept.map((word) => word.time),
    trimmed: true,
  };
}

/** What a caption says in the language that is seen below it, if it differs. */
export function secondLine(
  project: Captioned & Parameters<typeof asWritten>[0],
  cue: Cue,
  cuts?: readonly Cut[],
): { text: string; language?: LanguageName } | undefined {
  const second = secondLanguage(project);
  if (!second) return;
  const other = inLanguage(project, second);
  const { language } = other;
  const below = cueIn(cue, language);
  // Nobody has translated this one…
  if (language && !translationOf(below)) return;
  // …or there is only one thing to say.
  if (below.text === cueIn(cue, asWritten(project).language).text) return;
  const { tokens } = captionWords(other, below, cuts);
  if (tokens.length) return { text: tokens.join(" "), language };
}

export type CaptionGroup = {
  tokens: string[];
  /** Index of the first shown word within the whole caption. */
  from: number;
  /** When these words appear, for entrance animations. */
  start: number;
};
/**
 * The few words to show right now when a caption is split into short bursts.
 * Bursts are balanced (3-2-2 rather than 3-3-1) so no word is left stranded.
 */
export function captionGroup(
  words: Pick<CaptionWords, "tokens" | "timings">,
  cue: Pick<Cue, "start" | "end">,
  active: number,
  limit = 0,
): CaptionGroup {
  const count = words.tokens.length;
  if (limit < 1 || count <= limit)
    return { tokens: words.tokens, from: 0, start: cue.start };
  const groups = Math.ceil(count / limit);
  const base = Math.floor(count / groups);
  const larger = count % groups;
  let from = 0;
  let size = 0;
  for (let index = 0; index < groups; index++) {
    size = base + (index < larger ? 1 : 0);
    if (active < from + size) break;
    from += size;
  }
  const times = words.timings ?? estimatedWordTimes(cue, count);
  return {
    tokens: words.tokens.slice(from, from + size),
    from,
    start: from ? times[from][0] : cue.start,
  };
}
