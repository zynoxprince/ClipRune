import {
  MIN_CUT_SECONDS,
  MIN_KEPT_SECONDS,
  cutsOf,
  keptSeconds,
  normalizeCuts,
  retighten,
  type ClipRange,
  type Sound,
} from "./cuts";
import type { QuietRange } from "./quiet";
import { shared, wordedParts } from "./said";
import { joinSentences, wordsOf } from "./sentences";
import { MIN_CLIP_SECONDS } from "./timeline";
import type { Clip, Cut, Project, Word } from "./types";
import { lettersOf } from "./word-likeness";
import { followCaption, spread, spreadSpeech, wordsDuring } from "./word-times";

type Range = { start: number; end: number };
type Spoken = Pick<Project, "cues"> & Sound;

/** A word, or a whole sentence where the timing of single words is unknown. */
export type Piece = Range & { text: string; speaker?: number };
export type ClipText = {
  pieces: Piece[];
  /** Whether each piece is one word with its own timing. */
  exact: boolean;
};

/** Breath left on each side of a joint, so that speech flows on naturally. */
const BREATH = 0.07;
/** Longer gaps hold more than a breath, so they stay when a word goes. */
const LONGEST_BREATH = 1;
/** How far a caption's edge may be from where its speech really ends. */
const CAPTION_SLACK = 0.4;

/** What is said in a clip, in pieces that can be cut one by one. */
export function clipText(project: Spoken, range: Range): ClipText {
  const words = (project.words ?? []).filter((word) => {
    const middle = (word.start + word.end) / 2;
    return middle >= range.start && middle < range.end;
  });
  const cues = project.cues
    .filter(
      (cue) =>
        cue.text.trim() && cue.end > range.start && cue.start < range.end,
    )
    .sort((a, b) => a.start - b.start);
  // One of its videos can have captions without the times of their words.
  const isInexact = wordedParts(project).some(
    (part) => !part.hasWords && cues.some((cue) => shared(part, cue)),
  );
  if (words.length && !isInexact)
    return { pieces: correctSpelling(project, words), exact: true };
  const pieces = joinSentences(cues).map(
    ({ text, start, end, speaker }): Piece => ({
      text: text.trim(),
      start: Math.max(start, range.start),
      end: Math.min(end, range.end),
      speaker,
    }),
  );
  return { pieces: settle(pieces, project.waveform?.quiet), exact: false };
}

/** A single word of a clip. */
export type SpokenWord = Piece & {
  /** When it is said is only an estimate. */
  estimated?: true;
};
/** What is said in a clip word by word, however much is known about when. */
export function clipWords(project: Spoken, range: Range): SpokenWord[] {
  const { words = [], cues, waveform } = project;
  const isInside = ({ start, end }: Range) =>
    start + end >= range.start * 2 && start + end < range.end * 2;
  const heard = wordsDuring(words, range).filter(isInside);
  // Some of it may have been written down by somebody with better ears.
  const others = cues
    .filter((cue) => shared(cue, range) && !wordsDuring(words, cue).length)
    .flatMap(({ start, end, text, speaker }) => {
      const written = wordsOf(text);
      return spreadSpeech(start, end, written, waveform?.quiet).map(
        ([start, end], at): SpokenWord => ({
          ...{ text: written[at], start, end, speaker, estimated: true },
        }),
      );
    })
    .filter(isInside);
  return [
    ...(heard.length ? correctSpelling(project, heard) : []),
    ...others,
  ].sort((a, b) => a.start - b.start);
}

const lettersIn = (texts: readonly string[]) => texts.map(lettersOf).join("");
/** Show words the way somebody corrected them in the captions. */
function correctSpelling(project: Spoken, words: readonly Word[]): Piece[] {
  /** What to show from a word on, with nothing for others that belong to it. */
  const corrected = new Map<Word, Piece[]>();
  const own = new Set(words);
  const from = words[0].start;
  const to = words[words.length - 1].end;
  for (const cue of project.cues) {
    if (cue.end < from || cue.start > to) continue;
    const written = wordsOf(cue.text);
    const said = followCaption(project, cue, written);
    if (!said) continue;
    const same = said
      .filter(
        ({ heard, written }) =>
          lettersIn(heard.map(({ text }) => text)) === lettersIn(written),
      )
      .reduce((sum, { written }) => sum + written.length, 0);
    // A translation can have as many words, but they are not the same ones.
    if (same * 2 < written.length) continue;
    for (const { heard, written } of said) {
      // What somebody has left out of the caption is still heard.
      if (!written.length || !heard.every((word) => own.has(word))) continue;
      const [{ start, speaker }] = heard;
      const { end } = heard[heard.length - 1];
      const pieces = spread(start, end, written).map(
        ([start, end], at): Piece => ({
          ...{ text: written[at], start, end, speaker },
        }),
      );
      heard.forEach((word, at) => corrected.set(word, at ? [] : pieces));
    }
  }
  return words.flatMap(
    (word) =>
      corrected.get(word) ?? {
        text: word.text,
        start: word.start,
        end: word.end,
        speaker: word.speaker,
      },
  );
}

/** Captions end somewhere near their speech; silences show exactly where. */
function settle(pieces: Piece[], quiet: readonly QuietRange[] = []): Piece[] {
  if (!pieces.length) return pieces;
  const settled = pieces.map((piece) => ({ ...piece }));
  let next = 0;
  for (let index = 0; index <= settled.length; index++) {
    const before = settled[index - 1] as Piece | undefined;
    const after = settled[index] as Piece | undefined;
    const from = (before?.end ?? after!.start) - CAPTION_SLACK;
    const to = (after?.start ?? before!.end) + CAPTION_SLACK;
    while (next < quiet.length && quiet[next][1] <= from) next++;
    let best: QuietRange | undefined;
    let most = 0;
    for (let i = next; i < quiet.length && quiet[i][0] < to; i++) {
      const shared = Math.min(to, quiet[i][1]) - Math.max(from, quiet[i][0]);
      if (shared > most) {
        best = quiet[i];
        most = shared;
      }
    }
    if (!best) continue;
    if (before && best[0] - before.start > MIN_KEPT_SECONDS)
      before.end = best[0];
    if (after && after.end - best[1] > MIN_KEPT_SECONDS) after.start = best[1];
  }
  return settled;
}

/** Which of some ordered, separate ranges contains a moment, or else -1. */
function placeOf(ranges: readonly Range[], time: number): number {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle].end <= time) low = middle + 1;
    else high = middle;
  }
  return low < ranges.length && ranges[low].start <= time ? low : -1;
}

/** For each piece, whether the clip leaves it out. */
export function removedPieces(
  { pieces, exact }: ClipText,
  clip: ClipRange,
): boolean[] {
  const all = cutsOf(clip);
  if (exact)
    return pieces.map(({ start, end }) => placeOf(all, (start + end) / 2) >= 0);
  // A shortened pause inside a sentence does not remove the sentence.
  const own = all.filter((cut) => cut.kind === "manual");
  return pieces.map(({ start, end }) => {
    const covered = own.reduce(
      (sum, cut) =>
        sum + Math.max(0, Math.min(end, cut.end) - Math.max(start, cut.start)),
      0,
    );
    return covered > (end - start) / 2;
  });
}

/** Longer runs of cut pieces are folded, except for a few at both ends. */
const FOLDS = {
  words: { least: 60, ends: 12 },
  sentences: { least: 10, ends: 2 },
};
/**
 * Which pieces to show when a clip leaves out a lot, like a reel does. Folded
 * ones are counted under the piece that comes after them.
 */
export function foldRemoved(
  removed: readonly boolean[],
  exact: boolean,
  /** One piece of every run that somebody unfolded. */
  opened: readonly number[] = [],
) {
  const { least, ends } = exact ? FOLDS.words : FOLDS.sentences;
  const visible: number[] = [];
  const folded = new Map<number, number>();
  for (let index = 0; index < removed.length;) {
    let end = index + 1;
    while (end < removed.length && removed[end] === removed[index]) end++;
    const open = opened.some((piece) => piece >= index && piece < end);
    const from = index + ends;
    const to = end - ends;
    const folds = removed[index] && end - index >= least && !open;
    for (; index < end; index++)
      if (!folds || index < from || index >= to) visible.push(index);
    if (folds) folded.set(to, to - from);
  }
  return { visible, folded };
}

/**
 * The clip's cuts once some neighbouring pieces are left out as well, or null
 * when next to nothing of the clip would remain.
 */
export function cutPieces(
  clip: ClipRange,
  { pieces }: ClipText,
  from: number,
  to: number,
): Cut[] | null {
  const { start } = pieces[from];
  const { end } = pieces[to];
  const before = pieces[from - 1] as Piece | undefined;
  const after = pieces[to + 1] as Piece | undefined;
  const left = before?.end ?? clip.start;
  const right = after?.start ?? clip.end;
  let cut: Range = {
    start:
      start - left > LONGEST_BREATH
        ? start - BREATH
        : Math.max(left, Math.min(start, left + (before ? BREATH : 0))),
    end:
      right - end > LONGEST_BREATH
        ? end + BREATH
        : Math.min(right, Math.max(end, right - (after ? BREATH : 0))),
  };
  // Words spoken at the same time leave no gap to cut in, and a word can be
  // shorter than the smallest cut.
  if (cut.end <= cut.start) cut = { start, end };
  const missing = MIN_CUT_SECONDS + 0.01 - (cut.end - cut.start);
  if (missing > 0)
    cut = { start: cut.start - missing / 2, end: cut.end + missing / 2 };
  const cuts = normalizeCuts(
    [...(clip.cuts ?? []), { ...cut, kind: "manual" }],
    clip,
  );
  return keptSeconds({ ...clip, cuts }) < MIN_CLIP_SECONDS ? null : cuts;
}

/** What to change so that some neighbouring pieces are heard again. */
export function restorePieces(
  clip: ClipRange & Pick<Clip, "tighten">,
  text: ClipText,
  from: number,
  to: number,
  sound: Spoken,
): Pick<Clip, "cuts" | "tighten"> {
  const { pieces } = text;
  const gone = removedPieces(text, clip);
  const first = pieces[from];
  const last = pieces[to];
  const before = pieces[from - 1] as Piece | undefined;
  const after = pieces[to + 1] as Piece | undefined;
  // Next to words that stay out, only a breath comes back with the piece.
  let start = gone[from - 1]
    ? Math.max(before!.end, first.start - BREATH)
    : (before?.end ?? clip.start);
  let end = gone[to + 1]
    ? Math.min(after!.start, last.end + BREATH)
    : (after?.start ?? clip.end);
  // Anything shorter would be swallowed by the cuts around it.
  const missing = MIN_KEPT_SECONDS + 0.01 - (end - start);
  if (missing > 0) {
    start -= missing / 2;
    end += missing / 2;
  }
  const cuts = cutsOf(clip).flatMap((cut) =>
    cut.end <= first.start || cut.start >= last.end
      ? [cut]
      : [
          { ...cut, end: Math.min(cut.end, start) },
          { ...cut, start: Math.max(cut.start, end) },
        ].filter((part) => part.end - part.start >= MIN_CUT_SECONDS),
  );
  const own = { ...clip, cuts: cuts.length ? cuts : undefined };
  if (!clip.tighten) return { cuts: own.cuts };
  const again = { ...own, cuts: retighten(own, sound) };
  const found = removedPieces(text, again)
    .slice(from, to + 1)
    .some(Boolean);
  // Automatic cuts that would take it away again have to stop being automatic.
  return found
    ? { cuts: own.cuts, tighten: undefined }
    : { cuts: again.cuts, tighten: clip.tighten };
}

/** What each of some cuts takes out, to show in a list of them. */
export function wordsInCuts(
  { pieces }: ClipText,
  cuts: readonly Range[],
): string[] {
  const words = cuts.map((): string[] => []);
  for (const { text, start, end } of pieces)
    words[placeOf(cuts, (start + end) / 2)]?.push(text);
  return words.map((some) => some.join(" "));
}
