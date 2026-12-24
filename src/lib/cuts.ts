import { hesitationsIn } from "./hesitations";
import { PROJECT_LIMITS } from "./project-limits";
import type { QuietRange } from "./quiet";
import { isSilent, shared, wordedParts } from "./said";
import { languagesIn } from "./spoken-language";
import type { Clip, Cut, Project, Word } from "./types";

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
const seconds = ({ start, end }: Range) => end - start;
/** What a clip shows of its video, and how fast. */
export type ClipRange = Pick<Clip, "start" | "end" | "cuts" | "speed">;
/** Beyond these, voices are hard to follow. */
export const CLIP_SPEED = { min: 0.5, max: 2 } as const;
/** Seconds of the video that go by in one second of the finished clip. */
export const speedOf = ({ speed = 1 }: Pick<Clip, "speed">) => speed;
export const speedLabel = (speed: number) => `${Number(speed.toFixed(2))}×`;
export const withSpeed = (clip: Clip, speed: number): Clip => ({
  ...clip,
  speed: speed === 1 ? undefined : speed,
});
/** What is known about when somebody speaks and when it is silent. */
export type Sound = Pick<Project, "words" | "waveform" | "parts" | "unwritten">;
const ALL: Range = { start: 0, end: Infinity };
/** Fillers are words, so somebody has to know those of some video in a range. */
export const knowsFillers = (sound: Sound, range = ALL) =>
  wordedParts(sound).some((part) => part.hasWords && shared(part, range));
/** Silence can also be heard without any transcript. */
export const knowsPauses = (sound: Sound, range = ALL) =>
  !unheardParts(sound).some((part) => shared(part, range));
/** The videos of which nobody knows yet when it is silent in them. */
const unheardParts = (sound: Sound) =>
  sound.waveform?.quiet
    ? []
    : wordedParts(sound).filter(({ hasWords }) => !hasWords);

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

type Tidied = Range & { cuts: readonly Cut[] };
const tidied = new WeakMap<readonly Cut[], Tidied>();
/**
 * What a clip leaves out, in order. Every picture asks for that several times,
 * and hours of a talk have thousands of cuts, so the answer is kept.
 */
export function cutsOf({ start, end, cuts }: ClipRange): readonly Cut[] {
  if (!cuts?.length) return [];
  const known = tidied.get(cuts);
  if (known?.start === start && known.end === end) return known.cuts;
  const tidy = { start, end, cuts: normalizeCuts(cuts, { start, end }) };
  tidied.set(cuts, tidy);
  return tidy.cuts;
}

/**
 * Find hesitations and dead air from word timestamps. Ranges are conservative:
 * they sit inside gaps between words, so no spoken word is ever clipped. Only
 * sounds count as hesitations; words such as "like" are left alone.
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
  const hesitates = hesitationsIn(languagesIn(words));
  const hesitations = new Set(
    fillers
      ? inside.filter(({ text }, at) => hesitates(text, inside[at - 1]?.text))
      : [],
  );
  const speech = inside.filter((word) => !hesitations.has(word));
  const cuts: Cut[] = [];
  if (hesitations.size) {
    let next = 0;
    for (const word of inside) {
      if (!hesitations.has(word)) {
        next++;
        continue;
      }
      let previous = next - 1;
      while (previous >= 0 && speech[previous].end > word.start) previous--;
      let following = next;
      while (following < speech.length && speech[following].start < word.end)
        following++;
      const before: Word | undefined = speech[previous];
      const after: Word | undefined = speech[following];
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

/** Shorten silences that were heard, leaving a breath around the speech. */
export function quietCuts(
  quiet: readonly QuietRange[],
  range: Range,
  maxPause = DEFAULT_MAX_PAUSE,
): Cut[] {
  const cuts: Cut[] = [];
  for (const [from, to] of quiet) {
    if (to <= range.start || from >= range.end) continue;
    const opens = from <= range.start;
    const closes = to >= range.end;
    // Nothing is said in this clip, so its silence is not a pause.
    if (opens && closes) return [];
    const start = opens ? range.start : from;
    const end = closes ? range.end : to;
    if (end - start <= (opens || closes ? EDGE_SILENCE : maxPause)) continue;
    cuts.push({
      kind: "pause",
      start: opens ? start : start + (closes ? EDGE_KEEP : KEPT_PAUSE / 2),
      end: closes ? end : end - (opens ? EDGE_KEEP : KEPT_PAUSE / 2),
    });
  }
  return normalizeCuts(cuts, range);
}

/**
 * Word timing tells fillers from speech; without it, listen for silence. Each
 * video of a source has the one or the other, and none of them is a pause as a
 * whole, even if it has no sound at all.
 */
export function findCuts(
  sound: Sound,
  range: Range,
  options: CutOptions,
): Cut[] {
  const { words = [], waveform: { quiet = [] } = {} } = sound;
  type Stretch = Range & { by: "words" | "silence" | "nothing" };
  const stretches: Stretch[] = [];
  for (const { start, end, hasWords } of wordedParts(sound)) {
    const by = hasWords
      ? "words"
      : isSilent(sound, { start, end })
        ? "nothing"
        : "silence";
    const last = stretches.at(-1);
    if (last?.by === by) last.end = end;
    else stretches.push({ start, end, by });
  }
  const cuts = stretches.flatMap(({ by, ...stretch }) => {
    const inside = shared(stretch, range);
    if (!inside || by === "nothing") return [];
    if (by === "words") return detectCuts(words, inside, options);
    return options.pauses ? quietCuts(quiet, inside, options.maxPause) : [];
  });
  return normalizeCuts(cuts, range);
}

export function keptRanges(clip: ClipRange) {
  const kept: Array<[number, number]> = [];
  let cursor = clip.start;
  for (const cut of cutsOf(clip)) {
    if (cut.start > cursor) kept.push([cursor, cut.start]);
    cursor = Math.max(cursor, cut.end);
  }
  if (clip.end > cursor) kept.push([cursor, clip.end]);
  return kept;
}
/** A cut this long leaves for another moment; shorter ones only tighten. */
export const JUMP_SECONDS = 2;
/** What a clip shows, as the moments a viewer would tell apart. */
export function momentsOf(clip: ClipRange): { start: number; end: number }[] {
  const moments: Range[] = [];
  for (const [start, end] of keptRanges(clip)) {
    const last = moments[moments.length - 1];
    if (last && start - last.end < JUMP_SECONDS) last.end = end;
    else moments.push({ start, end });
  }
  return moments;
}
/** Tells whether something is on screen at some point of a clip. */
export function heardIn(clip: ClipRange) {
  const moments = momentsOf(clip);
  return (range: Range) =>
    moments.some(({ start, end }) => range.end > start && range.start < end);
}
/** Seconds of the video that a clip leaves out. */
export function removedSeconds(clip: ClipRange) {
  return cutsOf(clip).reduce((total, cut) => total + seconds(cut), 0);
}
/** Seconds of the video that a clip shows. */
export const keptSeconds = (clip: ClipRange) =>
  clip.end - clip.start - removedSeconds(clip);
/** How long the finished clip is. */
export const outputDuration = (clip: ClipRange) =>
  keptSeconds(clip) / speedOf(clip);
/** The cut containing this source time, if any (preview skips to its end). */
export function cutAt(clip: ClipRange, time: number): Cut | undefined {
  return clip.cuts?.find((cut) => time >= cut.start && time < cut.end - 0.001);
}

/** A person's own cuts together with freshly found automatic ones. */
export function tightenedCuts(
  clip: ClipRange & Pick<Clip, "tighten">,
  sound: Sound,
  options: CutOptions,
): Cut[] | undefined {
  // What was found before stays where nobody could find it again.
  const unheard = options.pauses ? unheardParts(sound) : [];
  const own = (clip.cuts ?? []).filter(
    (cut) => cut.kind === "manual" || unheard.some((part) => shared(part, cut)),
  );
  // A reel leaves out most of a video, with all the pauses in there.
  const found = findCuts(sound, clip, options).filter(
    (cut) =>
      !own.some(({ start, end }) => cut.start >= start && cut.end <= end),
  );
  const room = Math.max(0, PROJECT_LIMITS.cutsPerClip - own.length);
  // Hours of video can hold more pauses than a clip stores; drop the shortest.
  if (found.length > room)
    found.sort((a, b) => seconds(b) - seconds(a)).length = room;
  const cuts = normalizeCuts([...own, ...found], clip);
  return cuts.length ? cuts : undefined;
}

/** Find the automatic cuts again, for example after moving a clip's edges. */
export function retighten(
  clip: ClipRange & Pick<Clip, "tighten">,
  sound: Sound,
): Cut[] | undefined {
  const { tighten } = clip;
  const isKnown = !!sound.waveform?.quiet || knowsFillers(sound, clip);
  return tighten && isKnown ? tightenedCuts(clip, sound, tighten) : clip.cuts;
}

/** Tells where source times inside the clip are on its exported timeline. */
export function outputClock(clip: ClipRange) {
  const cuts = cutsOf(clip);
  const speed = speedOf(clip);
  return (time: number): number => {
    let removed = 0;
    for (const cut of cuts) {
      if (time <= cut.start) break;
      removed += Math.min(time, cut.end) - cut.start;
    }
    return Math.max(0, time - clip.start - removed) / speed;
  };
}
/** The same for a single moment. */
export const outputTimeAt = (clip: ClipRange, time: number) =>
  outputClock(clip)(time);

/** The other way around: which source time some moment of the export shows. */
export function sourceClock(clip: ClipRange) {
  const kept = keptRanges(clip);
  const speed = speedOf(clip);
  return (played: number): number => {
    let left = played * speed;
    for (const [start, end] of kept) {
      if (left < end - start) return start + left;
      left -= end - start;
    }
    return clip.end + left;
  };
}
