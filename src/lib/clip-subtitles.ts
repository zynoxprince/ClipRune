import { projectForClip } from "./appearance";
import { leavesOut, shownCaption, type Captioned } from "./bleeps";
import {
  asWritten,
  isTranslated,
  languagesOf,
  type InLanguage,
} from "./caption-languages";
import { captionWords, secondLine } from "./caption-words";
import { languagesIn } from "./clip-languages";
import { normalizeCuts, outputClock, speedOf, type ClipRange } from "./cuts";
import { languageCode, languageOf } from "./languages";
import { serializeSubtitles } from "./transcript";
import type { CaptionLanguage, Clip, Cue, Project } from "./types";

/** Shorter than one 60 fps frame: a cut leaves nothing a viewer could read. */
const MIN_VISIBLE_SECONDS = 1 / 60;

/** Everything that decides about the captions of a clip. */
export type Subtitled = Captioned &
  Pick<Project, "cues"> &
  Partial<Pick<Project, "captionLanguage" | "captionSecond">>;
type Subject = ClipRange & Pick<Clip, "appearance">;

/** A project with a clip's own settings, in the language of its captions. */
export const asClipSays = <Source extends Subtitled>(
  project: Source,
  clip: Pick<Clip, "appearance">,
): InLanguage<Source> => asWritten(projectForClip(project, clip));

/** The captions of a clip with their settings applied, on its own timeline. */
function heardCues(
  project: Subtitled,
  clip: ClipRange,
  /** Along with what is seen below them. */
  both = false,
): Cue[] {
  const written = asWritten(project);
  const cuts = normalizeCuts(clip.cuts ?? [], clip);
  const at = outputClock(clip);
  return written.cues.flatMap((cue, index) => {
    if (cue.end <= clip.start || cue.start >= clip.end) return [];
    const start = at(Math.max(cue.start, clip.start));
    const end = at(Math.min(cue.end, clip.end));
    if (end - start < MIN_VISIBLE_SECONDS) return [];
    const { tokens, trimmed } = captionWords(written, cue, cuts);
    if (!tokens.length) return [];
    const text = trimmed ? tokens.join(" ") : shownCaption(written, cue);
    const below = both && secondLine(project, project.cues[index], cuts);
    return [
      { ...cue, start, end, text: below ? `${text}\n${below.text}` : text },
    ];
  });
}
/** A project with a clip's settings, or with one language and nothing below. */
function seenIn<Source extends Subtitled>(
  project: Source,
  clip: Pick<Clip, "appearance">,
  language?: CaptionLanguage,
): Source {
  const styled = projectForClip(project, clip);
  return language
    ? { ...styled, captionLanguage: language, captionSecond: "none" }
    : styled;
}
/**
 * Captions on the exported clip's own timeline: they start at zero, follow the
 * footage as cuts close up, and omit words that were cut from the audio. What
 * nobody gets to hear has stars.
 */
export const clipCues = (
  project: Subtitled,
  clip: Subject,
  /** One of its languages, or the large one of the video. */
  language?: CaptionLanguage,
): Cue[] => heardCues(seenIn(project, clip, language), clip);

/** The languages that captions of a clip can be had in, if there are several. */
export function clipLanguages(
  { cues }: Pick<Project, "cues">,
  { start, end }: Pick<Clip, "start" | "end">,
): CaptionLanguage[] {
  const said = cues.filter((cue) => cue.end > start && cue.start < end);
  const others = languagesOf(said);
  return others.length ? ["original", ...others] : [];
}

/** Tells files that say the same in several languages apart. */
export function fileLanguage(
  project: Pick<Project, "cues"> & Partial<Pick<Project, "clips">>,
  language: CaptionLanguage,
): string {
  if (language !== "original") return languageCode(language);
  const spoken = languageOf(project.cues);
  return spoken && !languagesIn(project).includes(spoken)
    ? languageCode(spoken)
    : language;
}

/** SRT or WebVTT that stays in sync with the exported video, cuts and speed included. */
export function serializeClipSubtitles(
  project: Subtitled & Pick<Project, "speakers">,
  clip: Subject,
  vtt = false,
  /** One of its languages, or whatever is seen in the video. */
  language?: CaptionLanguage,
): string {
  const { cues, speakers } = project;
  const seen = seenIn(project, clip, language);
  if (
    !normalizeCuts(clip.cuts ?? [], clip).length &&
    speedOf(clip) === 1 &&
    !leavesOut(seen) &&
    !isTranslated(seen)
  )
    return serializeSubtitles(cues, clip.start, clip.end, vtt, speakers);
  const heard = heardCues(seen, clip, true);
  return serializeSubtitles(heard, 0, Infinity, vtt, speakers);
}
