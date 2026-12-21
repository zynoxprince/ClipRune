import { normalizeCuts, retighten } from "./cuts";
import { PROJECT_LIMITS } from "./project-limits";
import { MIN_CLIP_SECONDS } from "./timeline";
import type { Clip, Word } from "./types";

/** Change a clip's edges and bring everything that depends on them along. */
export function resizeClip(
  clip: Clip,
  range: Partial<Pick<Clip, "start" | "end">>,
  words: readonly Word[] | undefined,
): Clip {
  const next = { ...clip, ...range };
  // Automatic cuts are found again; a person's own cuts are kept as they are.
  if (next.tighten) next.cuts = retighten(next, words);
  return next;
}

/** Whether both halves would still be long enough to be clips. */
export const canSplit = (clip: Pick<Clip, "start" | "end">, time: number) =>
  time - clip.start >= MIN_CLIP_SECONDS && clip.end - time >= MIN_CLIP_SECONDS;

/** Cut one clip into two that play back to back, like the original did. */
export function splitClip(
  clip: Clip,
  time: number,
  words: readonly Word[] | undefined,
  newId: string,
): [Clip, Clip] | null {
  if (!canSplit(clip, time)) return null;
  const half = (part: Clip): Clip => {
    if (part.tighten) return { ...part, cuts: retighten(part, words) };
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
    half({ ...rest, ...kept, end: time }),
    half({
      ...rest,
      id: newId,
      start: time,
      title: titled(clip.title, " (part 2)"),
    }),
  ];
}

export function duplicateClip(clip: Clip, newId: string): Clip {
  return { ...clip, id: newId, title: titled(clip.title, " copy") };
}

const titled = (title: string, suffix: string) =>
  title.slice(0, PROJECT_LIMITS.clipTitleCharacters - suffix.length) + suffix;
