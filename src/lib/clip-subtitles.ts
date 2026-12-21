import { captionWords } from "./caption-words";
import { normalizeCuts, outputTimeAt } from "./cuts";
import { serializeSubtitles } from "./transcript";
import type { Clip, Cue, Project } from "./types";

/** Shorter than one 60 fps frame: a cut leaves nothing a viewer could read. */
const MIN_VISIBLE_SECONDS = 1 / 60;
type ClipRange = Pick<Clip, "start" | "end" | "cuts">;

/**
 * Captions on the exported clip's own timeline: they start at zero, follow the
 * footage as cuts close up, and omit words that were cut from the audio.
 */
export function clipCues(
  project: Pick<Project, "cues" | "words">,
  clip: ClipRange,
): Cue[] {
  const cuts = normalizeCuts(clip.cuts ?? [], clip);
  return project.cues.flatMap((cue) => {
    if (cue.end <= clip.start || cue.start >= clip.end) return [];
    const start = outputTimeAt(clip, Math.max(cue.start, clip.start));
    const end = outputTimeAt(clip, Math.min(cue.end, clip.end));
    if (end - start < MIN_VISIBLE_SECONDS) return [];
    const { tokens, trimmed } = captionWords(project, cue, cuts);
    if (!tokens.length) return [];
    return [
      { ...cue, start, end, text: trimmed ? tokens.join(" ") : cue.text },
    ];
  });
}

/** SRT or WebVTT that stays in sync with the exported video, cuts included. */
export function serializeClipSubtitles(
  project: Pick<Project, "cues" | "words">,
  clip: ClipRange,
  vtt = false,
): string {
  if (!normalizeCuts(clip.cuts ?? [], clip).length)
    return serializeSubtitles(project.cues, clip.start, clip.end, vtt);
  return serializeSubtitles(clipCues(project, clip), 0, Infinity, vtt);
}
