import { z } from "zod";
import { askForJson } from "./openrouter";
import { wordsOf } from "./sentences";
import type { Cue, Project, VisualSettings } from "./types";

export type Emphasis = { keywords: string[]; emoji?: string };

const STOP = new Set(
  `a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its just like me more most my no nor not now of off on once only or other our out over own really same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who why will with would you your yours yeah okay right know going gonna got get one thing things way lot much many even still actually basically literally let can't won't ain't`.split(
    /\s+/,
  ),
);
/** Words that tend to carry the punch of a short-form sentence. */
const POWER = new Set(
  `never always secret secrets free money best worst biggest fastest easiest mistake mistakes truth lie lies hack hacks stop start win fail failure failing love hate crazy insane huge massive powerful simple easy hard impossible instantly nobody everyone everything nothing real fake proven guaranteed dangerous warning why how new now today first last only`.split(
    /\s+/,
  ),
);
/** "I'm", "you'll" and "don't" are as common as the words in them. */
const CONTRACTION = /(?:n't|'(?:m|re|ve|ll|d))$/u;
/** Everyday words that say little on their own. */
export function isStopWord(word: string): boolean {
  const plain = normalizeToken(word).replace(/’/g, "'");
  return STOP.has(plain) || STOP.has(plain.replace(CONTRACTION, ""));
}
/** Words that carry weight in a spoken sentence. */
export const isPowerWord = (word: string) => POWER.has(normalizeToken(word));
/** Prefix keys match plurals and -ing/-ed forms ("mistakes", "winning"). */
export const EMOJI_MAP: Record<string, string> = {
  money: "💰",
  cash: "💵",
  dollar: "💵",
  rich: "🤑",
  free: "🎁",
  love: "❤️",
  heart: "❤️",
  fire: "🔥",
  hot: "🔥",
  idea: "💡",
  think: "🤔",
  brain: "🧠",
  smart: "🧠",
  learn: "📚",
  study: "📚",
  book: "📖",
  time: "⏰",
  clock: "⏰",
  fast: "⚡",
  quick: "⚡",
  speed: "⚡",
  warning: "⚠️",
  mistake: "⚠️",
  danger: "⚠️",
  secret: "🤫",
  quiet: "🤫",
  win: "🏆",
  winner: "🏆",
  best: "🏆",
  goal: "🎯",
  target: "🎯",
  focus: "🎯",
  grow: "📈",
  growth: "📈",
  increase: "📈",
  rocket: "🚀",
  launch: "🚀",
  start: "🚀",
  laugh: "😂",
  funny: "😂",
  happy: "😊",
  smile: "😊",
  sad: "😢",
  cry: "😢",
  crazy: "🤯",
  insane: "🤯",
  mind: "🤯",
  wow: "😮",
  shock: "😱",
  scary: "😱",
  strong: "💪",
  power: "💪",
  work: "💼",
  business: "💼",
  job: "💼",
  home: "🏠",
  house: "🏠",
  food: "🍕",
  eat: "🍽️",
  coffee: "☕",
  sleep: "😴",
  tired: "😴",
  health: "🩺",
  doctor: "🩺",
  phone: "📱",
  video: "🎬",
  camera: "🎥",
  music: "🎵",
  song: "🎵",
  world: "🌍",
  earth: "🌍",
  star: "⭐",
  magic: "✨",
  amazing: "✨",
  beautiful: "✨",
  question: "❓",
  answer: "✅",
  right: "✅",
  correct: "✅",
  wrong: "❌",
  fail: "❌",
  stop: "🛑",
  eye: "👀",
  look: "👀",
  watch: "👀",
  listen: "👂",
  plant: "🌱",
  water: "💧",
  student: "🎓",
  teach: "🍎",
  practice: "🔁",
  repeat: "🔁",
};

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

function emojiFor(tokens: string[]): string | undefined {
  for (const token of tokens) {
    const word = normalizeToken(token);
    if (!word) continue;
    if (EMOJI_MAP[word]) return EMOJI_MAP[word];
    for (const stem of [
      word.replace(/(ing|ed|es|s)$/u, ""),
      word.replace(/(ing|ed)$/u, "e"),
    ])
      if (stem.length > 2 && EMOJI_MAP[stem]) return EMOJI_MAP[stem];
  }
}

function score(token: string, position: number, total: number): number {
  const word = normalizeToken(token);
  if (!word || isStopWord(token)) return 0;
  let value = 0;
  if (/\d/.test(token)) value += 5;
  if (POWER.has(word)) value += 4;
  // Most alphabets have no capitals, so nothing can be told from them there.
  if (
    token.length > 1 &&
    token === token.toUpperCase() &&
    /\p{Lu}/u.test(token)
  )
    value += 3;
  if (word.length >= 7) value += 1.5 + Math.min(2, (word.length - 7) * 0.2);
  if (position === total - 1) value += 0.3;
  return value;
}

/** Offline picker: no network, no cost. Tasteful: ~1 keyword per caption. */
export function heuristicEmphasis(cues: readonly Cue[]): Map<string, Emphasis> {
  const result = new Map<string, Emphasis>();
  let sinceEmoji = 3;
  for (const cue of cues) {
    const tokens = wordsOf(cue.text);
    const ranked = tokens
      .map((token, index) => ({
        word: normalizeToken(token),
        value: score(token, index, tokens.length),
      }))
      .filter((entry) => entry.value >= 1.5)
      .sort((a, b) => b.value - a.value);
    const keywords: string[] = [];
    for (const entry of ranked) {
      if (keywords.includes(entry.word)) continue;
      if (keywords.length >= (tokens.length >= 8 ? 2 : 1)) break;
      keywords.push(entry.word);
    }
    // Spread emoji out so captions do not turn into confetti.
    const emoji =
      sinceEmoji >= 2 && keywords.length ? emojiFor(tokens) : undefined;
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
  return applyEmphasis(cues, heuristicEmphasis(plain), (cue) =>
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
