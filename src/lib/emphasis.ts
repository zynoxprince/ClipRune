import { z } from "zod";
import { idiomOf, type Idiom } from "./idiom";
import { askForJson } from "./openrouter";
import { countWords, wordsOf } from "./sentences";
import type { Cue, Project, VisualSettings } from "./types";

export type Emphasis = { keywords: string[]; emoji?: string };

/** From the first letter or digit to the last one, with the marks on it. */
const WORD = /[\p{L}\p{N}$%](?:.*[\p{L}\p{N}$%])?\p{M}*/su;
export function normalizeToken(token: string): string {
  const [word = ""] = token.toLowerCase().match(WORD) ?? [];
  return word.replace(/['’]s$/u, "");
}
/** True when this word of the cue is one of its emphasized keywords. */
export function isKeyword(
  { keywords }: Pick<Cue, "keywords">,
  token: string,
): boolean {
  if (!keywords?.length) return false;
  const word = normalizeToken(token);
  if (!word) return false;
  // Projects from before have them without the last vowel of a Hindi word.
  return keywords.includes(word) || keywords.includes(withoutMarks(word));
}
const withoutMarks = (word: string) => word.replace(/\p{M}+$/u, "");

/** Without spaces between words, a whole caption would be one "word". */
const isUnspaced = (token: string) => countWords(token) > 2;
function score(
  token: string,
  position: number,
  total: number,
  { isSmall, saysNothing, isStrong, hasNumber }: Idiom,
): number {
  const word = normalizeToken(token);
  if (!word || isSmall(token) || isUnspaced(token)) return 0;
  let value = 0;
  if (/\p{Nd}/u.test(token)) value += 5;
  else if (hasNumber(token)) value += 2;
  const strong = isStrong(token);
  if (strong) value += 4;
  // Most alphabets have no capitals, so nothing can be told from them there.
  const isCapital = /^\P{L}*\p{Lu}/u.test(token);
  const isLoud =
    token.length > 1 && token === token.toUpperCase() && /\p{Lu}/u.test(token);
  if (isLoud) value += 3;
  const isName = isCapital && !isLoud && position > 0;
  // A long word tends to say more, if it says anything.
  if (word.length >= 7 && (strong || !saysNothing(token, isName)))
    value += 1.5 + Math.min(2, (word.length - 7) * 0.2);
  if (position === total - 1) value += 0.3;
  return value;
}

/** The words that carry a line: one of them, or two of a longer one. */
function strongest(tokens: readonly string[], idiom: Idiom): string[] {
  const ranked = tokens
    .map((token, index) => ({
      word: normalizeToken(token),
      value: score(token, index, tokens.length, idiom),
    }))
    .filter((entry) => entry.value >= 1.5)
    .sort((a, b) => b.value - a.value);
  return [...new Set(ranked.map(({ word }) => word))].slice(
    0,
    tokens.length >= 8 ? 2 : 1,
  );
}
const carrying = new WeakMap<Cue, string[]>();
/** The same for a caption that nobody could pick any words of. */
export function keywordsOf(cue: Cue, cues: readonly Cue[]): string[] {
  let words = carrying.get(cue);
  if (!words) {
    words = strongest(wordsOf(cue.text), idiomOf(cues));
    carrying.set(cue, words);
  }
  return words;
}

/** Offline picker: no network, no cost. Tasteful: ~1 keyword per caption. */
export function heuristicEmphasis(
  cues: readonly Cue[],
  idiom = idiomOf(cues),
): Map<string, Emphasis> {
  const result = new Map<string, Emphasis>();
  let sinceEmoji = 3;
  for (const cue of cues) {
    const tokens = wordsOf(cue.text);
    const keywords = strongest(tokens, idiom);
    // Spread emoji out so captions do not turn into confetti.
    const emoji =
      sinceEmoji >= 2 && keywords.length
        ? tokens.map(idiom.emojiOf).find(Boolean)
        : undefined;
    sinceEmoji = emoji ? 0 : sinceEmoji + 1;
    if (keywords.length || emoji)
      result.set(cue.id, { keywords, ...(emoji ? { emoji } : {}) });
  }
  return result;
}

const emojiGlyph = z
  .string()
  .max(16)
  .refine(
    (value) =>
      value.length > 0 &&
      Array.from(
        new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
          value,
        ),
      ).length === 1 &&
      /\p{Extended_Pictographic}/u.test(value),
    "Not a single emoji",
  );
const aiSchema = z.object({
  items: z.array(
    z.object({
      i: z.number().int().nonnegative(),
      keywords: z.array(z.string().max(60)).max(3).default([]),
      emoji: z.union([z.string(), z.null()]).optional(),
    }),
  ),
});

/** Keep only keywords that really occur in the caption, and one valid emoji. */
export function parseEmphasisResponse(
  raw: unknown,
  batch: readonly Cue[],
): Map<string, Emphasis> {
  const parsed = aiSchema.safeParse(raw);
  const result = new Map<string, Emphasis>();
  if (!parsed.success) return result;
  for (const item of parsed.data.items) {
    const cue = batch[item.i];
    if (!cue) continue;
    const present = new Set(wordsOf(cue.text).map(normalizeToken));
    const keywords = [
      ...new Set(
        item.keywords.map(normalizeToken).filter((w) => present.has(w)),
      ),
    ].slice(0, 2);
    const glyph =
      typeof item.emoji === "string"
        ? emojiGlyph.safeParse(item.emoji.trim())
        : undefined;
    const emoji = glyph?.success ? glyph.data : undefined;
    if (keywords.length || emoji)
      result.set(cue.id, { keywords, ...(emoji ? { emoji } : {}) });
  }
  return result;
}

const BATCH = 80;
export async function aiEmphasis({
  cues,
  ...request
}: {
  cues: readonly Cue[];
  key: string;
  model: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<Map<string, Emphasis>> {
  const merged = new Map<string, Emphasis>();
  for (let from = 0; from < cues.length; from += BATCH) {
    request.signal.throwIfAborted();
    const batch = cues.slice(from, from + BATCH);
    const answer = await askForJson({
      ...request,
      instructions:
        'You style captions for short-form videos. For each numbered caption choose 0 to 2 words worth emphasizing (copy them exactly as written; favor numbers, strong claims and the punchline) and optionally one emoji that matches the meaning. Be sparing: roughly one caption in three gets an emoji, and many captions need none. Reply with JSON only: {"items":[{"i":0,"keywords":["word"],"emoji":"💡"}]}. Use null for no emoji. Never invent words.',
      material: batch.map((cue, i) => `${i}. ${cue.text}`).join("\n"),
      failure: "Caption styling failed",
    });
    for (const [id, value] of parseEmphasisResponse(answer, batch))
      merged.set(id, value);
  }
  return merged;
}

/** Write picked emphasis onto cues; cues without a pick are cleared in scope. */
export function applyEmphasis(
  cues: readonly Cue[],
  picked: Map<string, Emphasis>,
  inScope: (cue: Cue) => boolean,
): Cue[] {
  return cues.map((cue) => {
    if (!inScope(cue)) return cue;
    const { keywords: _k, emoji: _e, ...rest } = cue;
    void _k;
    void _e;
    const pick = picked.get(cue.id);
    return pick
      ? {
          ...rest,
          ...(pick.keywords.length ? { keywords: pick.keywords } : {}),
          ...(pick.emoji ? { emoji: pick.emoji } : {}),
        }
      : rest;
  });
}

/** Whether these settings show key words or emoji. */
export const showsEmphasis = ({
  captionKeywords,
  captionEmoji,
}: Pick<Partial<VisualSettings>, "captionKeywords" | "captionEmoji">) =>
  !!captionKeywords || !!captionEmoji;

/** Pick words to highlight in captions that have none yet; others stay. */
export function fillEmphasis(
  cues: readonly Cue[],
  inScope: (cue: Cue) => boolean,
): Cue[] {
  const plain = cues.filter(
    (cue) => !cue.keywords?.length && !cue.emoji && inScope(cue),
  );
  const ids = new Set(plain.map((cue) => cue.id));
  return applyEmphasis(cues, heuristicEmphasis(plain, idiomOf(cues)), (cue) =>
    ids.has(cue.id),
  );
}

/** New captions with their key words and emoji, where a style shows them. */
export const emphasizeNew = (
  project: Pick<Project, "captionKeywords" | "captionEmoji" | "clips">,
  cues: Cue[],
): Cue[] =>
  showsEmphasis(project) ||
  project.clips.some(({ appearance }) => showsEmphasis(appearance ?? {}))
    ? fillEmphasis(cues, () => true)
    : cues;
