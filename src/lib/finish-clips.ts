import { applyAppearance, projectForClip } from "./appearance";
import { draftLanguage, postIn, withWords } from "./clip-languages";
import {
  DEFAULT_MAX_PAUSE,
  heardIn,
  knowsFillers,
  knowsPauses,
  removedSeconds,
  retighten,
} from "./cuts";
import { fillEmphasis, showsEmphasis } from "./emphasis";
import { idiomOf } from "./idiom";
import { shorten } from "./local-suggestions";
import { DISTURBING, noiseBelowVoice } from "./noise-level";
import { draftPost, isUntitled } from "./social-post";
import { STYLE_TEMPLATES, type Style } from "./style-templates";
import { applyStyle, sizesIn } from "./text-sizes";
import { formatLength } from "./transcript";
import type { Aspect, Clip, Project, VisualSettings } from "./types";

/** What to do with clips so that they are ready to post. */
export type FinishOptions = {
  /** Id of a template or a saved style; absent keeps the current look. */
  template?: string;
  /** Highlight a strong word here and there. */
  keywords: boolean;
  /** Cut long pauses, and filler words where word timing is known. */
  tighten: boolean;
  /** Show the clip's title over its first seconds, and find one if it has none. */
  title: boolean;
  /** Draft what to write when the clip is published. */
  post: boolean;
  /** Bring voices, and whole clips, to the same loudness. */
  loudness: boolean;
  /** Turn steady noise down where people would hear it. */
  noise: boolean;
};
export const NO_FINISH: FinishOptions = {
  keywords: false,
  tighten: false,
  title: false,
  post: false,
  loudness: false,
  noise: false,
};
/** Everything that makes a clip ready, in the look it has. */
export const POLISH: FinishOptions = {
  keywords: true,
  tighten: true,
  title: true,
  post: true,
  loudness: true,
  noise: true,
};
/** Titles on the picture have to be read at a glance. */
const HEADLINE_LENGTH = 60;

/** Give the chosen clips a finished look. Other clips stay as they are. */
export function finishClips(
  project: Project,
  ids: readonly string[],
  { template, keywords, tighten, title, post, loudness, noise }: FinishOptions,
  styles: readonly Style[] = STYLE_TEMPLATES,
): Project {
  const chosen = new Set(ids);
  const look = styles.find(({ id }) => id === template);
  const from = look?.aspect;
  const style: Partial<VisualSettings> = {
    ...look?.style,
    ...(keywords && { captionKeywords: true }),
    ...(loudness && { evenLoudness: true }),
  };
  let next = project;
  if (Object.keys(style).length)
    next = project.clips.every((clip) => chosen.has(clip.id))
      ? applyStyle(project, style, from)
      : project.clips.reduce((styled, clip) => {
          const own =
            chosen.has(clip.id) && missing(project, clip, style, from);
          return own ? applyAppearance(styled, own, clip.id) : styled;
        }, project);
  if (noise) next = turnNoiseDown(next, chosen);
  const clips = next.clips.map((clip) => {
    if (!chosen.has(clip.id)) return clip;
    const finished = { ...clip };
    if (title && isUntitled(clip))
      finished.title = draftPost(project, clip, "original").title;
    if (title && !clip.headline && !isUntitled(finished))
      finished.headline = shorten(
        finished.title,
        HEADLINE_LENGTH,
        idiomOf(project.cues),
      );
    if (tighten && knowsPauses(project, clip)) {
      finished.tighten = {
        fillers: knowsFillers(project, clip),
        pauses: true,
        // Somebody may have been stricter, or more careful, already.
        maxPause: clip.tighten?.maxPause ?? DEFAULT_MAX_PAUSE,
      };
      finished.cuts = retighten(finished, project);
    }
    const language = draftLanguage(project, clip);
    if (!post || postIn(clip, language)) return finished;
    const draft = draftPost(project, finished, language);
    return withWords(finished, { post: draft }, language);
  });
  const heard = clips
    .filter((clip) => chosen.has(clip.id))
    .map((clip) => heardIn(clip));
  const cues = showsEmphasis(style)
    ? fillEmphasis(project.cues, (cue) => heard.some((within) => within(cue)))
    : project.cues;
  return { ...next, clips, cues };
}

/** Where noise disturbs, and nobody has decided about it yet. */
function turnNoiseDown(project: Project, chosen: ReadonlySet<string>): Project {
  const noisy = project.clips.filter((clip) => {
    if (!chosen.has(clip.id) || projectForClip(project, clip).noise)
      return false;
    const below = noiseBelowVoice(project.waveform, clip);
    return below !== undefined && below < DISTURBING;
  });
  const quieter = { noise: "reduce" } as const;
  if (noisy.length && noisy.length === project.clips.length)
    return applyAppearance(project, quieter);
  return noisy.reduce(
    (next, clip) => applyAppearance(next, quieter, clip.id),
    project,
  );
}

/** The settings a clip does not have yet; others would only mark it as special. */
function missing(
  project: Project,
  clip: Clip,
  style: Partial<VisualSettings>,
  /** The shape that its text sizes are made for. */
  from: Aspect | undefined,
): Partial<VisualSettings> | undefined {
  const current = projectForClip(project, clip);
  const { aspect } = current;
  const fitted = { ...style, ...sizesIn(aspect, style, from ?? aspect) };
  const changes = Object.entries(fitted).filter(
    ([key, value]) => current[key as keyof VisualSettings] !== value,
  );
  return changes.length ? Object.fromEntries(changes) : undefined;
}

/** What finishing did to some clips, or nothing if they were finished already. */
export function describeFinish(
  before: Project,
  after: Project,
  ids: readonly string[],
): string {
  const chosen = new Set(ids);
  const pairs = before.clips.flatMap((was) => {
    const is =
      chosen.has(was.id) && after.clips.find(({ id }) => id === was.id);
    return is ? [{ was, is }] : [];
  });
  const some = (test: (clip: Clip, project: Project) => unknown) =>
    pairs.some(({ was, is }) => !test(was, before) && test(is, after));
  const shorter = pairs.reduce(
    (sum, { was, is }) => sum + removedSeconds(is) - removedSeconds(was),
    0,
  );
  const highlighted = after.cues.some(
    ({ keywords }, index) =>
      keywords && keywords !== before.cues[index].keywords,
  );
  return inWords([
    shorter >= 0.1 &&
      `cut ${formatLength(shorter, shorter < 10 ? 1 : 0)} of ${pairs.some(({ was }) => knowsFillers(before, was)) ? "fillers and silence" : "silence"}`,
    (highlighted ||
      some((clip, project) => projectForClip(project, clip).captionKeywords)) &&
      "highlighted key words",
    some((clip, project) => projectForClip(project, clip).evenLoudness) &&
      "evened out the loudness",
    some((clip, project) => {
      const { noise = "keep" } = projectForClip(project, clip);
      return noise !== "keep";
    }) && "turned the noise down",
    some((clip) => clip.headline) && "put a title on the picture",
    some((clip, project) => postIn(clip, draftLanguage(project, clip))) &&
      "drafted a post",
  ]);
}
function inWords(parts: (string | false)[]) {
  const said = parts.filter((part) => part !== false);
  return said.length < 2
    ? said.join("")
    : `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}`;
}
