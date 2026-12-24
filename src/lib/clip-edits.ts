import { withoutLostWords, withTextsOnly } from "./clip-languages";
import { normalizeCuts, retighten, type Sound } from "./cuts";
import { edgeAt } from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import { soundsBetween } from "./sound-edits";
import { followEdges, sortTexts } from "./text-overlays";
import { MIN_CLIP_SECONDS } from "./timeline";
import type { Clip, Project } from "./types";

/** What has to be known about a source to change its clips. */
type Source = Sound & Pick<Project, "parts">;

/** Which of some new clips a project does not have yet: twice helps nobody. */
export const notThereYet = (
  clips: readonly Clip[],
  possible: readonly Clip[],
): Clip[] =>
  possible.filter(
    ({ start, end }) =>
      !clips.some(
        (clip) =>
          Math.abs(clip.start - start) < 0.1 && Math.abs(clip.end - end) < 0.1,
      ),
  );

/** Change a clip's edges and bring everything that depends on them along. */
export function resizeClip(
  clip: Clip,
  changes: Partial<Clip>,
  source: Source,
): Clip {
  const next = { ...clip, ...changes };
  next.start = edgeAt(source, "start", next.start);
  next.end = edgeAt(source, "end", next.end);
  // Automatic cuts are found again; a person's own cuts are kept as they are.
  if (next.tighten) next.cuts = retighten(next, source);
  if (next.texts) next.texts = followEdges(next.texts, clip, next);
  return next;
}

/** Whether both halves would still be long enough to be clips. */
export const canSplit = (clip: Pick<Clip, "start" | "end">, time: number) =>
  time - clip.start >= MIN_CLIP_SECONDS && clip.end - time >= MIN_CLIP_SECONDS;

/** Cut one clip into two that play back to back, like the original did. */
export function splitClip(
  clip: Clip,
  time: number,
  source: Source,
  newId: string,
): [Clip, Clip] | null {
  if (!canSplit(clip, time)) return null;
  const half = (whole: Clip): Clip => {
    const part = withoutLostWords({
      ...whole,
      ...(whole.texts && { texts: textsOf(whole) }),
      ...(whole.sounds && { sounds: soundsBetween(whole.sounds, whole) }),
    });
    if (part.tighten) return { ...part, cuts: retighten(part, source) };
    if (!part.cuts?.length) return part;
    const cuts = normalizeCuts(part.cuts, part);
    return { ...part, cuts: cuts.length ? cuts : undefined };
  };
  // What describes the opening moment stays with the opening half.
  const { score, reason, hook, headline, post, ...rest } = clip;
  const opening = { score, reason, hook, headline, post };
  const kept = Object.fromEntries(
    Object.entries(opening).filter(([, value]) => value !== undefined),
  );
  return [
    half({ ...rest, ...kept, end: edgeAt(source, "end", time) }),
    half({
      ...withTextsOnly(rest),
      id: newId,
      start: edgeAt(source, "start", time),
      title: titled(clip.title, " (part 2)"),
    }),
  ];
}

/** The texts that begin or go on in this part of a clip. */
const textsOf = ({ texts = [], start, end }: Clip) =>
  sortTexts(texts.filter((item) => item.end > start && item.start < end));

export function duplicateClip(clip: Clip, newId: string): Clip {
  return { ...clip, id: newId, title: titled(clip.title, " copy") };
}

const titled = (title: string, suffix: string) =>
  title.slice(0, PROJECT_LIMITS.clipTitleCharacters - suffix.length) + suffix;
