import { isFiller } from "./cuts";
import { wordsOf } from "./sentences";
import type { Cue, Cut, Project, Word } from "./types";

const WORD_SLACK = 0.08;

/**
 * The recognized words behind a caption, when there is exactly one per written
 * word. Captions edited to a different length have no usable match.
 */
export function spokenWords(
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end">,
  count: number,
): Word[] | null {
  const words = project.words;
  if (!words?.length || count < 1) return null;
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start < cue.start - WORD_SLACK) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < words.length && words[end].start < cue.end + WORD_SLACK) end++;
  return end - lo === count ? words.slice(lo, end) : null;
}

/**
 * Exact per-word seconds when the speech model's words still line up with this
 * caption (same count, in order). Edited captions fall back to estimates.
 */
export function wordTimes(
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end">,
  count: number,
): Array<[number, number]> | null {
  return (
    spokenWords(project, cue, count)?.map((word) => [word.start, word.end]) ??
    null
  );
}

/** An even split of the caption, used whenever exact timing is unavailable. */
export function estimatedWordTimes(
  cue: Pick<Cue, "start" | "end">,
  count: number,
): Array<[number, number]> {
  const step = (cue.end - cue.start) / Math.max(1, count);
  return Array.from({ length: count }, (_, i) => [
    cue.start + step * i,
    cue.start + step * (i + 1),
  ]);
}

export function activeWordIndex(
  time: number,
  cue: Pick<Cue, "start" | "end">,
  count: number,
  timings: Array<[number, number]> | null,
): number {
  if (timings) {
    let index = 0;
    for (let i = 0; i < timings.length; i++)
      if (timings[i][0] <= time + 0.01) index = i;
    return index;
  }
  return Math.max(
    0,
    Math.min(
      count - 1,
      Math.floor(((time - cue.start) / (cue.end - cue.start)) * count),
    ),
  );
}

export type CaptionWords = {
  /** Words that are still heard, in caption order. */
  tokens: string[];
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
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end" | "text">,
  cuts?: readonly Cut[],
): CaptionWords {
  const tokens = wordsOf(cue.text);
  const spoken = spokenWords(project, cue, tokens.length);
  const exact: Array<[number, number]> | null =
    spoken?.map((word) => [word.start, word.end]) ?? null;
  const touching = cuts?.filter(
    (cut) => cut.end > cue.start && cut.start < cue.end,
  );
  if (!touching?.length) return { tokens, timings: exact, trimmed: false };
  const times = exact ?? estimatedWordTimes(cue, tokens.length);
  const removed = (index: number) => {
    const middle = (times[index][0] + times[index][1]) / 2;
    const cut = touching.find((c) => middle >= c.start && middle < c.end);
    if (cut?.kind === "manual") return true;
    const filler = isFiller({ text: tokens[index] });
    // A corrected caption can hold a real word where a hesitation was heard.
    if (spoken) return !!cut && (filler || !isFiller(spoken[index]));
    // Without exact timing an automatic pause cut may land on a real word by
    // estimate alone, so only hesitations are hidden.
    return filler && touching.some((c) => c.kind === "filler");
  };
  const kept = tokens
    .map((text, index) => ({ text, time: times[index] }))
    .filter((_, index) => !removed(index));
  if (kept.length === tokens.length)
    return { tokens, timings: exact, trimmed: false };
  // "Um, so we…" becomes "So we…" when its capitalized opener is removed.
  if (kept.length && kept[0].text !== tokens[0] && /^\p{Lu}/u.test(tokens[0]))
    kept[0] = {
      ...kept[0],
      text: kept[0].text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()),
    };
  return {
    tokens: kept.map((word) => word.text),
    timings: kept.map((word) => word.time),
    trimmed: true,
  };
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
