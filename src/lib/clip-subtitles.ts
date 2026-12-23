import { projectForClip } from "./appearance";
import { leavesOut, shownCaption, type Captioned } from "./bleeps";
import { captionWords } from "./caption-words";
import { normalizeCuts, outputClock, speedOf, type ClipRange } from "./cuts";
import { serializeSubtitles } from "./transcript";
import type { Clip, Cue, Project } from "./types";

/** Shorter than one 60 fps frame: a cut leaves nothing a viewer could read. */
const MIN_VISIBLE_SECONDS = 1 / 60;

/** Everything that decides about the captions of a clip. */
export type Subtitled = Captioned & Pick<Project, "cues">;
type Subject = ClipRange & Pick<Clip, "appearance">;

/**
 * Captions on the exported clip's own timeline: they start at zero, follow the
 * footage as cuts close up, and omit words that were cut from the audio. What
 * nobody gets to hear has stars.
 */
export function clipCues(source: Subtitled, clip: Subject): Cue[] {
  const project = projectForClip(source, clip);
  const cuts = normalizeCuts(clip.cuts ?? [], clip);
  const at = outputClock(clip);
  return project.cues.flatMap((cue) => {
    if (cue.end <= clip.start || cue.start >= clip.end) return [];
    const start = at(Math.max(cue.start, clip.start));
    const end = at(Math.min(cue.end, clip.end));
    if (end - start < MIN_VISIBLE_SECONDS) return [];
    const { tokens, trimmed } = captionWords(project, cue, cuts);
    if (!tokens.length) return [];
    const text = trimmed ? tokens.join(" ") : shownCaption(project, cue);
    return [{ ...cue, start, end, text }];
  });
}

/** SRT or WebVTT that stays in sync with the exported video, cuts and speed included. */
export function serializeClipSubtitles(
  project: Subtitled & Pick<Project, "speakers">,
  clip: Subject,
  vtt = false,
): string {
  const { cues, speakers } = project;
  if (
    !normalizeCuts(clip.cuts ?? [], clip).length &&
    speedOf(clip) === 1 &&
    !leavesOut(projectForClip(project, clip))
  )
    return serializeSubtitles(cues, clip.start, clip.end, vtt, speakers);
  const heard = clipCues(project, clip);
  return serializeSubtitles(heard, 0, Infinity, vtt, speakers);
}
