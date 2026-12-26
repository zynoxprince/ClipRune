import { keptSeconds, momentsOf } from "./cuts";
import { normalizeToken } from "./emphasis";
import { ENGLISH, idiomOf, type Idiom } from "./idiom";
import { partRanges, rangeAt } from "./parts";
import {
  countWords,
  ENDS_SENTENCE,
  isPunctuated,
  joinCaptions,
  joinSentences,
  PAUSE,
  spokenSentences,
  wordsOf,
} from "./sentences";
import type { Clip, Cue, Project } from "./types";

type Range = { start: number; end: number };
export type SuggestionOptions = {
  minDuration: number;
  maxDuration: number;
  count: number;
  /** What the person is looking for, in their own words. */
  focus?: string;
  /** Moments that are clips already and need not be suggested again. */
  taken?: readonly Range[];
  /** How people talk there. Unset, the captions tell. */
  idiom?: Idiom;
};
export type Suggestion = Required<
  Pick<Clip, "start" | "end" | "title" | "score" | "reason" | "hook">
>;

const ASKS = /[?？؟]["'”’»)\]]*\s*$/u;
const TITLE_LENGTH = 80;

/** Signs in a sentence at which a part of it is finished. */
const CLAUSE = /[,;:–—،؛](?=\s)|[、，]/gu;
/** What is of no use anymore at the end of what is left. */
const LOOSE = /(?:[\s,;:–—،؛、，([{«“„]|(?<=\s)["'])+$/u;
/**
 * Shorten to a length at the end of a clause where possible, or else after a
 * word that says something: "harder than you…" becomes "harder…".
 */
export function shorten(
  text: string,
  limit: number,
  { clausesOf, isSmall }: Pick<Idiom, "clausesOf" | "isSmall"> = ENGLISH,
): string {
  const characters = Array.from(text);
  if (characters.length <= limit) return text;
  const cut = characters.slice(0, limit - 1).join("");
  const [clause] = [
    ...[...text.matchAll(CLAUSE)].map(({ index }) => index),
    ...clausesOf(text),
  ]
    .map((index) => text.slice(0, index).replace(LOOSE, ""))
    .filter(({ length }) => length < limit && length > limit * 0.4)
    .sort((a, b) => b.length - a.length);
  if (clause) return clause;
  let end: number | undefined;
  for (
    let space = cut.lastIndexOf(" ");
    space > limit * 0.5;
    space = cut.lastIndexOf(" ", space - 1)
  ) {
    end ??= space;
    if (isSmall(cut.slice(space + 1, end))) end = space;
    else if (space < end) break;
  }
  return `${cut.slice(0, end).replace(LOOSE, "")}…`;
}

/** Words that say something; "How are you doing?" has none. */
const hasContent = (words: readonly string[], { isSmall }: Idiom) =>
  words.some((word) => normalizeToken(word).length > 2 && !isSmall(word));

type Appeal = { value: number; reasons: string[] };
/** How well some spoken words would work as the first thing a viewer hears. */
export function openingAppeal(text: string, idiom = ENGLISH): Appeal {
  const point = idiom.tidy(text);
  const words = wordsOf(point);
  const count = countWords(point);
  const isStrong = idiom.opensStrongly(point);
  const reasons: string[] = [];
  let value = 0;
  if (idiom.isSmallTalk(point) || !hasContent(words, idiom)) value -= 1;
  else if (ASKS.test(point) && count > 2) {
    value += 1.1;
    reasons.push("opens with a question");
  }
  if (isStrong) {
    value += 1.1;
    if (!reasons.length) reasons.push("opens with a clear claim");
  }
  if (idiom.hasNumber(point)) {
    value += 0.7;
    reasons.push("mentions a number");
  }
  value += Math.min(0.9, words.filter(idiom.isStrong).length * 0.45);
  if (idiom.addresses(point)) value += 0.4;
  if (idiom.pointsBack(point) && !isStrong) value -= 0.9;
  if (count < 3) value -= 0.8;
  else if (count <= 14) value += 0.3;
  else if (count > 30) value -= 0.3;
  return { value, reasons };
}

type Line = Cue & {
  /** From 0 to 1: whether a thought can begin or finish here. */
  opens: number;
  closes: number;
  /** The first thing said here that makes sense on its own. */
  thought: string;
  appeal: Appeal;
  /** Spoken words, and how many of them carry meaning. */
  words: number;
  strong: number;
  asks: boolean;
  takeaway: boolean;
  smallTalk: boolean;
  /** "Wow." or "Yeah, right." after somebody else's point. */
  reaction: boolean;
  /** One bit for each term of the focus this line mentions. */
  focus: number;
};

/** What is the same in every form of a word that somebody looks for. */
const termOf = (word: string, { stem }: Idiom) => stem(normalizeToken(word));
function focusTerms(focus: string | undefined, idiom: Idiom) {
  const terms = wordsOf(focus ?? "")
    .filter((word) => hasContent([word], idiom))
    .map((word) => termOf(word, idiom));
  // A bit mask holds 30 terms, which is more than anybody types here.
  return [...new Set(terms)].slice(0, 30);
}

function readLines(
  cues: readonly Cue[],
  terms: readonly string[],
  idiom: Idiom,
): Line[] {
  const spoken = cues
    .filter((cue) => cue.text.trim() && cue.end > cue.start)
    .sort((a, b) => a.start - b.start);
  const punctuated = isPunctuated(spoken);
  const ordered = joinSentences(spoken);
  const closes = ordered.map((cue, index) => {
    if (ENDS_SENTENCE.test(cue.text)) return 1;
    const next = ordered[index + 1];
    if (!next || next.start - cue.end >= PAUSE) return 0.7;
    // Automatic captions without punctuation give no hint, so any line will do.
    return punctuated ? 0.1 : 0.5;
  });
  return ordered.map((cue, index) => {
    // Short captions often hold only the beginning of a sentence.
    let said = cue.text;
    for (
      let next = index + 1;
      punctuated &&
      next < Math.min(ordered.length, index + 4) &&
      (closes[next - 1] < 0.5 || countWords(idiom.tidy(said)) < 4);
      next++
    )
      said = joinCaptions([said, ordered[next].text]);
    const thought = firstThought(said, idiom);
    const tokens = wordsOf(cue.text);
    const words = countWords(cue.text);
    const stems = terms.length ? tokens.map((word) => termOf(word, idiom)) : [];
    return {
      ...cue,
      opens: index ? closes[index - 1] : 1,
      closes: closes[index],
      thought,
      appeal: openingAppeal(thought, idiom),
      words,
      strong: tokens.filter((word) => /\d/.test(word) || idiom.isStrong(word))
        .length,
      asks: ASKS.test(cue.text),
      takeaway: idiom.isTakeaway(cue.text),
      smallTalk: idiom.isSmallTalk(cue.text),
      reaction: words < 4 || !hasContent(tokens, idiom),
      focus: terms.reduce(
        (mask, term, bit) =>
          stems.some((word) => word === term || word.startsWith(term))
            ? mask | (1 << bit)
            : mask,
        0,
      ),
    };
  });
}

/** The first sentence that says something, not just "Honestly?". */
function firstThought(text: string, { tidy }: Idiom): string {
  const parts = spokenSentences(text);
  let thought = "";
  for (const part of parts) {
    thought = joinCaptions([thought, part]);
    if (countWords(tidy(thought)) >= 4) break;
  }
  return thought || text;
}

const bits = (mask: number) => {
  let count = 0;
  for (let rest = mask; rest; rest &= rest - 1) count++;
  return count;
};
const shared = (a: Range, b: Range) =>
  Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
const overlap = (a: Range, b: Range) =>
  shared(a, b) / Math.min(a.end - a.start, b.end - b.start);
/** Overlapping ranges as one, in order. */
function union(ranges: readonly Range[]): Range[] {
  const merged: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end)
      last.end = Math.max(last.end, range.end);
    else merged.push({ start: range.start, end: range.end });
  }
  return merged;
}

/** A question that somebody else takes up with more than a word or two. */
const answered = (lines: readonly Line[], first: number, last: number) =>
  lines[first].asks &&
  last > first &&
  lines[first].speaker !== undefined &&
  lines[first + 1].speaker !== lines[first].speaker &&
  lines
    .slice(first + 1, Math.min(last, first + 3) + 1)
    .some((line) => line.words > 6 && !line.smallTalk);

/** All that is said, with the part of the source in which that is. */
function linesOf(
  { cues, ...source }: Pick<Project, "cues" | "duration" | "parts">,
  terms: readonly string[],
  idiom: Idiom,
): (Line & { part: Range })[] {
  const parts = partRanges(source);
  const said = new Map(parts.map((part) => [part, [] as Cue[]]));
  for (const cue of cues)
    said.get(rangeAt(parts, (cue.start + cue.end) / 2))!.push(cue);
  return parts.flatMap((part) =>
    readLines(said.get(part)!, terms, idiom).map((line) => ({
      ...line,
      part,
    })),
  );
}

/**
 * Moments that are clips already. One that is much longer than what somebody is
 * looking for, like all of a video, is what they are looking in.
 */
export const takenMoments = (
  clips: readonly Clip[],
  { maxDuration }: Pick<SuggestionOptions, "maxDuration">,
): Range[] =>
  clips
    .filter((clip) => keptSeconds(clip) <= 2 * maxDuration)
    .flatMap(momentsOf);

type Candidate = Range & { first: number; last: number; value: number };

/** A share of 100, spread so that ordinary moments land around the middle. */
const asScore = (value: number) =>
  Math.round(100 / (1 + Math.exp(-(value - 2.7) / 1.5)));

/**
 * Find moments worth clipping from the transcript alone. Nothing leaves the
 * device: this looks for a strong opening, a finished thought and a lively
 * pace, which is an editorial guess and not a prediction of views. None of them
 * goes from one part of the source into the next.
 */
export function suggestClips(
  source: Pick<Project, "cues" | "duration" | "parts">,
  options: SuggestionOptions,
): Suggestion[] {
  const { minDuration, maxDuration, count, focus, taken = [] } = options;
  const { idiom = idiomOf(source.cues) } = options;
  const terms = focusTerms(focus, idiom);
  const lines = linesOf(source, terms, idiom);
  const known = union(taken);
  const ideal = minDuration + (maxDuration - minDuration) * 0.45;
  const spread = Math.max(1, maxDuration - minDuration);

  const judge = (first: number, last: number, range: Range): number => {
    const opening = lines[first];
    const closing = lines[last];
    const length = range.end - range.start;
    let spoken = 0;
    let talking = 0;
    let strong = 0;
    let lulls = 0;
    let smallTalk = 0;
    let mask = 0;
    for (let index = first; index <= last; index++) {
      const line = lines[index];
      spoken += line.words;
      talking += line.end - line.start;
      strong += line.strong;
      mask |= line.focus;
      if (line.smallTalk) smallTalk++;
      if (index > first && line.start - lines[index - 1].end > 2.5) lulls++;
    }
    let value = opening.appeal.value + opening.opens + closing.closes;
    if (opening.reaction && !opening.asks) value -= 0.8;
    if (closing.asks) value -= 0.8;
    if (closing.takeaway) value += 0.6;
    if (closing.reaction) value -= 0.4;
    else if (closing.words <= 14) value += 0.2;
    if (answered(lines, first, last)) value += 0.5;
    value -= Math.min(2, smallTalk * 0.7);
    value += 0.6 * (1 - (2 * Math.abs(length - ideal)) / spread);
    const pace = spoken / length;
    if (pace < 1.2) value -= 0.8;
    else if (pace >= 1.8) value += 0.3;
    if (talking / length < 0.7) value -= 0.5;
    value -= lulls * 0.4;
    value += Math.min(0.8, (strong / Math.max(1, spoken)) * 9);
    if (terms.length)
      value += mask ? 0.8 + (2.4 * bits(mask)) / terms.length : -1.6;
    return value;
  };

  /** Moments that begin and end well enough, a few for every opening. */
  const collect = (threshold: number) => {
    const found: Candidate[] = [];
    for (let first = 0; first < lines.length; first++) {
      if (lines[first].opens < threshold) continue;
      const { part } = lines[first];
      const start = Math.max(
        part.start,
        first ? lines[first - 1].end : 0,
        lines[first].start - 0.15,
      );
      const endings: Candidate[] = [];
      for (let last = first; lines[last]?.part === part; last++) {
        const next = lines[last + 1]?.start ?? part.end;
        const end = Math.min(
          part.end,
          Math.max(lines[last].end, Math.min(next, lines[last].end + 0.3)),
        );
        if (end - start > maxDuration) break;
        if (end - start < minDuration || lines[last].closes < threshold)
          continue;
        const from = Math.min(start, lines[first].start);
        const range = { start: Math.max(part.start, from), end };
        // At least half of a suggestion has to be news.
        if (
          known.reduce((sum, clip) => sum + shared(clip, range), 0) >
          (end - start) / 2
        )
          continue;
        const value = judge(first, last, range);
        endings.push({ ...range, first, last, value });
      }
      endings.sort((a, b) => b.value - a.value);
      found.push(...endings.slice(0, 3));
    }
    return found;
  };
  let candidates = collect(0.5);
  // Better a clip that starts mid-sentence than none at all.
  if (!candidates.length) candidates = collect(0);

  const chosen: Candidate[] = [];
  candidates.sort((a, b) => b.value - a.value);
  for (const candidate of candidates) {
    // Fewer good moments beat a list padded with weak ones.
    if (chosen.length >= count || candidate.value < candidates[0].value - 3.2)
      break;
    if (chosen.every((other) => overlap(other, candidate) <= 0.15))
      chosen.push(candidate);
  }
  return chosen.map(({ start, end, first, last, value }) => ({
    start,
    end,
    score: Math.max(1, Math.min(99, asScore(value))),
    title:
      titleFrom(
        lines.slice(first, Math.min(last, first + 3) + 1).map((l) => l.thought),
        idiom,
      ) || "Untitled moment",
    hook: shorten(idiom.tidy(lines[first].thought), 200, idiom),
    reason: explain(lines, first, last, terms),
  }));
}

/** The strongest of a few spoken thoughts, tidied up to work as a title. */
export function titleFrom(
  thoughts: readonly string[],
  idiom = ENGLISH,
): string {
  const best = thoughts
    .map((thought, index) => ({
      thought,
      value: openingAppeal(thought, idiom).value - index * 0.35,
    }))
    .filter(({ thought }) => countWords(idiom.tidy(thought)) > 2)
    .sort((a, b) => b.value - a.value)[0];
  const title = idiom.tidy(best?.thought ?? thoughts[0] ?? "");
  return shorten(title.replace(/[.,;:…。।۔]+$/u, ""), TITLE_LENGTH, idiom);
}

function explain(
  lines: readonly Line[],
  first: number,
  last: number,
  terms: readonly string[],
): string {
  const closing = lines[last];
  const reasons = [...lines[first].appeal.reasons];
  if (terms.length && lines.slice(first, last + 1).some((line) => line.focus))
    reasons.unshift("matches what you are looking for");
  if (answered(lines, first, last)) reasons.push("gets a real answer");
  if (closing.takeaway) reasons.push("lands on a takeaway");
  else if (closing.closes === 1 && !closing.asks)
    reasons.push("ends on a finished thought");
  const shown = reasons.slice(0, 3);
  if (!shown.length) return "A self-contained stretch at a good length.";
  const list =
    shown.length > 1
      ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`
      : shown[0];
  return `${list.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())}.`;
}
