import type { Clip, Cut, Word } from "./types";

/** Hesitation sounds only; real words such as "like" or "you know" are left alone. */
export const FILLER_WORDS: ReadonlySet<string> = new Set([
  "um",
  "umm",
  "uhm",
  "uh",
  "uhh",
  "er",
  "erm",
  "hm",
  "hmm",
  "mm",
  "mmm",
]);
export const MIN_CUT_SECONDS = 0.08;
export const MIN_KEPT_SECONDS = 0.2;
const FILLER_PAD = 0.03;
/** Breath left where a filler and its surrounding silence are removed. */
const FILLER_KEEP = 0.14;
export const DEFAULT_MAX_PAUSE = 0.55;
/** Natural breath left in place of a removed pause. */
export const KEPT_PAUSE = 0.2;
const EDGE_SILENCE = 0.35;
const EDGE_KEEP = 0.12;

export type CutOptions = {
  fillers: boolean;
  pauses: boolean;
  /** Gaps longer than this are shortened. */
  maxPause?: number;
};
type Range = { start: number; end: number };

export function isFiller(word: Pick<Word, "text">): boolean {
  return FILLER_WORDS.has(
    word.text
      .toLowerCase()
      .replace(/[^\p{L}]/gu, "")
      .trim(),
  );
}

/** Sort, clamp to the range, merge overlaps, and drop slivers and tiny islands. */
export function normalizeCuts(cuts: readonly Cut[], range: Range): Cut[] {
  const sorted = cuts
    .map((cut) => ({
      ...cut,
      start: Math.max(range.start, cut.start),
      end: Math.min(range.end, cut.end),
    }))
    .filter(
      (cut) =>
        Number.isFinite(cut.start) &&
        Number.isFinite(cut.end) &&
        cut.end - cut.start >= MIN_CUT_SECONDS,
    )
    .sort((a, b) => a.start - b.start);
  const merged: Cut[] = [];
  for (const cut of sorted) {
    const last = merged[merged.length - 1];
    // Merge overlaps, and bridge a kept island too short to be worth keeping.
    if (last && cut.start - last.end < MIN_KEPT_SECONDS) {
      last.end = Math.max(last.end, cut.end);
      // Auto kinds merge into "filler"; only a user's own cut stays "manual".
      if (last.kind !== cut.kind)
        last.kind =
          last.kind === "manual" || cut.kind === "manual" ? "manual" : "filler";
    } else merged.push({ ...cut });
  }
  return merged.filter((cut) => cut.end - cut.start >= MIN_CUT_SECONDS);
}

/**
 * Find hesitations and dead air from word timestamps. Ranges are conservative:
 * they sit inside gaps between words, so no spoken word is ever clipped.
 */
export function detectCuts(
  words: readonly Word[],
  range: Range,
  { fillers, pauses, maxPause = DEFAULT_MAX_PAUSE }: CutOptions,
): Cut[] {
  const inside = words
    .filter(
      (word) =>
        word.end > range.start &&
        word.start < range.end &&
        word.end > word.start,
    )
    .sort((a, b) => a.start - b.start);
  const speech = inside.filter((word) => !(fillers && isFiller(word)));
  const cuts: Cut[] = [];
  if (fillers) {
    for (const word of inside.filter(isFiller)) {
      const before = [...speech].reverse().find((s) => s.end <= word.start);
      const after = speech.find((s) => s.start >= word.end);
      // Timestamps hug the sound, so cutting only the filler's own span leaves
      // an audible sliver. Remove the whole gap around it, keeping a short breath.
      const gapStart = (before?.end ?? range.start) + FILLER_KEEP / 2;
      const gapEnd = (after?.start ?? range.end) - FILLER_KEEP / 2;
      const tight = {
        start: Math.max(before?.end ?? range.start, word.start - FILLER_PAD),
        end: Math.min(after?.start ?? range.end, word.end + FILLER_PAD),
      };
      const wide =
        Math.min(gapStart, word.start) <= gapStart &&
        gapEnd - gapStart >= word.end - word.start + 0.04;
      cuts.push({
        kind: "filler",
        start: wide ? Math.min(gapStart, word.start) : tight.start,
        end: wide ? Math.max(gapEnd, word.end) : tight.end,
      });
    }
  }
  if (pauses && speech.length) {
    const first = speech[0];
    const last = speech[speech.length - 1];
    if (first.start - range.start > EDGE_SILENCE)
      cuts.push({
        kind: "pause",
        start: range.start,
        end: first.start - EDGE_KEEP,
      });
    if (range.end - last.end > EDGE_SILENCE)
      cuts.push({
        kind: "pause",
        start: last.end + EDGE_KEEP,
        end: range.end,
      });
    for (let i = 1; i < speech.length; i++) {
      const gap = speech[i].start - speech[i - 1].end;
      if (gap > maxPause)
        cuts.push({
          kind: "pause",
          start: speech[i - 1].end + KEPT_PAUSE / 2,
          end: speech[i].start - KEPT_PAUSE / 2,
        });
    }
  }
  return normalizeCuts(cuts, range);
}

export function keptRanges(clip: Pick<Clip, "start" | "end" | "cuts">) {
  const cuts = normalizeCuts(clip.cuts ?? [], clip);
  const kept: Array<[number, number]> = [];
  let cursor = clip.start;
  for (const cut of cuts) {
    if (cut.start > cursor) kept.push([cursor, cut.start]);
    cursor = Math.max(cursor, cut.end);
  }
  if (clip.end > cursor) kept.push([cursor, clip.end]);
  return kept;
}
export function removedSeconds(clip: Pick<Clip, "start" | "end" | "cuts">) {
  return normalizeCuts(clip.cuts ?? [], clip).reduce(
    (total, cut) => total + (cut.end - cut.start),
    0,
  );
}
export function outputDuration(clip: Pick<Clip, "start" | "end" | "cuts">) {
  return clip.end - clip.start - removedSeconds(clip);
}
/** The cut containing this source time, if any (preview skips to its end). */
export function cutAt(
  clip: Pick<Clip, "start" | "end" | "cuts">,
  time: number,
): Cut | undefined {
  return clip.cuts?.find((cut) => time >= cut.start && time < cut.end - 0.001);
}

/** Recompute auto cuts for a clip, keeping any manual cuts the user made. */
export function retighten(
  clip: Pick<Clip, "start" | "end" | "cuts" | "tighten">,
  words: readonly Word[] | undefined,
): Cut[] | undefined {
  if (!clip.tighten || !words?.length) return clip.cuts;
  const manual = (clip.cuts ?? []).filter((cut) => cut.kind === "manual");
  const cuts = normalizeCuts(
    [...manual, ...detectCuts(words, clip, clip.tighten)],
    clip,
  );
  return cuts.length ? cuts : undefined;
}

/** Position on the exported timeline for a source time inside the clip. */
export function outputTimeAt(
  clip: Pick<Clip, "start" | "end" | "cuts">,
  time: number,
): number {
  let removed = 0;
  for (const cut of normalizeCuts(clip.cuts ?? [], clip)) {
    if (time <= cut.start) break;
    removed += Math.min(time, cut.end) - cut.start;
  }
  return Math.max(0, time - clip.start - removed);
}
