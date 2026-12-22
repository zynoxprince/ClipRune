import {
  normalizeCuts,
  outputClock,
  outputDuration,
  outputTimeAt,
} from "./cuts";
import type { Clip, Cue, Project } from "./types";

const PUSH_ZOOM = 0.12;
const PUNCH_ZOOM = 0.14;
/** Shots shorter than this feel like jitter rather than emphasis. */
const MIN_SHOT_SECONDS = 1.6;
/** Used between captions when a transcript has no sentence punctuation. */
const UNPUNCTUATED_SHOT_SECONDS = 3;
const SENTENCE_END = /[.!?…。！？]["'”’)\]]*\s*$/u;

type ClipRange = Pick<Clip, "start" | "end" | "cuts">;

/**
 * Source times where a punch-in changes: after each cut, which also disguises
 * the jump, and at the start of each sentence.
 */
export function shotStarts(cues: readonly Cue[], clip: ClipRange): number[] {
  const inside = cues.filter(
    (cue) => cue.start > clip.start && cue.start < clip.end,
  );
  const punctuated = inside.some((cue) => SENTENCE_END.test(cue.text));
  const sentences: number[] = [];
  let previous = cues.findLast((cue) => cue.start <= clip.start);
  for (const cue of inside) {
    if (!punctuated || (previous && SENTENCE_END.test(previous.text)))
      sentences.push(cue.start);
    previous = cue;
  }
  const jumps = normalizeCuts(clip.cuts ?? [], clip).map((cut) => cut.end);
  const gap = punctuated ? MIN_SHOT_SECONDS : UNPUNCTUATED_SHOT_SECONDS;
  const starts = [clip.start];
  const timeOf = outputClock(clip);
  let last = 0;
  for (const time of [...sentences, ...jumps].sort((a, b) => a - b)) {
    const at = timeOf(time);
    if (at - last < gap) continue;
    starts.push(time);
    last = at;
  }
  return starts;
}

let memo: { cues: readonly Cue[]; clip: ClipRange; starts: number[] } | null =
  null;
function cachedShotStarts(cues: readonly Cue[], clip: ClipRange) {
  // Rendering asks for the same clip every frame; projects update immutably.
  if (memo?.cues !== cues || memo.clip !== clip)
    memo = { cues, clip, starts: shotStarts(cues, clip) };
  return memo.starts;
}

/** Extra zoom for this moment; 1 means the picture is not moving. */
export function motionZoom(
  project: Pick<Project, "motion" | "cues" | "duration">,
  time: number,
  clip: ClipRange,
): number {
  if (project.motion === "push") {
    const total = outputDuration(clip);
    const progress = total > 0 ? outputTimeAt(clip, time) / total : 0;
    return 1 + PUSH_ZOOM * Math.min(1, Math.max(0, progress));
  }
  if (project.motion === "punch") {
    const starts = cachedShotStarts(project.cues, clip);
    let shot = 0;
    while (shot + 1 < starts.length && starts[shot + 1] <= time + 1e-3) shot++;
    return shot % 2 ? 1 + PUNCH_ZOOM : 1;
  }
  return 1;
}
