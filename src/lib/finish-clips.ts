import { applyAppearance } from "./appearance";
import {
  DEFAULT_MAX_PAUSE,
  knowsFillers,
  knowsPauses,
  retighten,
} from "./cuts";
import { fillEmphasis } from "./emphasis";
import { shorten } from "./local-suggestions";
import { draftPost } from "./social-post";
import { STYLE_TEMPLATES } from "./style-templates";
import type { Clip, Cue, Project, VisualSettings } from "./types";

/** What to do with clips so that they are ready to post. */
export type FinishOptions = {
  /** Id of a style template; absent keeps the current look. */
  template?: string;
  /** Highlight a strong word here and there. */
  keywords: boolean;
  /** Cut long pauses, and filler words where word timing is known. */
  tighten: boolean;
  /** Show the clip's title over its first seconds. */
  title: boolean;
  /** Draft what to write when the clip is published. */
  post: boolean;
  /** Bring voices, and whole clips, to the same loudness. */
  loudness: boolean;
};
export const NO_FINISH: FinishOptions = {
  keywords: false,
  tighten: false,
  title: false,
  post: false,
  loudness: false,
};
/** Titles on the picture have to be read at a glance. */
const HEADLINE_LENGTH = 60;

const overlaps = (cue: Cue, clip: Clip) =>
  cue.end > clip.start && cue.start < clip.end;

/** Give the chosen clips a finished look. Other clips stay as they are. */
export function finishClips(
  project: Project,
  ids: readonly string[],
  { template, keywords, tighten, title, post, loudness }: FinishOptions,
): Project {
  const chosen = new Set(ids);
  const style: Partial<VisualSettings> = {
    ...STYLE_TEMPLATES.find(({ id }) => id === template)?.style,
    ...(keywords && { captionKeywords: true }),
    ...(loudness && { evenLoudness: true }),
  };
  let next = project;
  if (Object.keys(style).length)
    next = project.clips.every((clip) => chosen.has(clip.id))
      ? applyAppearance(project, style)
      : ids.reduce((styled, id) => applyAppearance(styled, style, id), project);
  const clips = next.clips.map((clip) => {
    if (!chosen.has(clip.id)) return clip;
    const finished = { ...clip };
    if (title && !clip.headline)
      finished.headline = shorten(clip.title, HEADLINE_LENGTH);
    if (tighten && knowsPauses(project)) {
      finished.tighten = {
        fillers: knowsFillers(project),
        pauses: true,
        maxPause: DEFAULT_MAX_PAUSE,
      };
      finished.cuts = retighten(finished, project);
    }
    if (post && !clip.post) finished.post = draftPost(project, finished);
    return finished;
  });
  const cues =
    style.captionKeywords || style.captionEmoji
      ? fillEmphasis(project.cues, (cue) =>
          clips.some((clip) => chosen.has(clip.id) && overlaps(cue, clip)),
        )
      : project.cues;
  return { ...next, clips, cues };
}
