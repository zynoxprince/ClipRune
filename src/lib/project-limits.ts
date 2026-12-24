import type { Cue, Project } from "./types";
import { MAX_CROP_KEYFRAMES } from "./crop-motion";
import { MAX_SCENES, movementError } from "./split-view";

export const PROJECT_LIMITS = {
  cues: 20_000,
  words: 250_000,
  /** Half a day of talking has about as many pauses. */
  cutsPerClip: 10_000,
  broll: 200,
  filmSeconds: 86_400,
  captionCharacters: 20_000,
  speakers: 100,
  speakerNameCharacters: 60,
  /** Reading that aloud takes about two hours. */
  scriptCharacters: 100_000,
  clips: 1_000,
  parts: 100,
  fileNameCharacters: 300,
  analysisRuns: 1_000,
  translationRuns: 10,
  /** In one of these runs. */
  translationCaptions: 500,
  translationCharacters: 50_000,
  /** In one caption that a model translates. */
  translatedCharacters: 4_000,
  projectNameCharacters: 300,
  clipTitleCharacters: 300,
  headlineCharacters: 160,
  textsPerClip: 100,
  textCharacters: 300,
  soundsPerClip: 200,
  chapters: 500,
  chapterTitleCharacters: 200,
  bleeps: 2_000,
  unwritten: 2_000,
  bleepWords: 200,
  bleepWordCharacters: 60,
  bleepTextCharacters: 300,
  handleCharacters: 40,
  /** About 300 KB, as a logo travels with backups, presets and undo. */
  logoCharacters: 400_000,
  artworkCharacters: 400_000,
  postTitleCharacters: 300,
  postCaptionCharacters: 5_000,
  hashtagCharacters: 100,
  hashtags: 30,
  musicNameCharacters: 200,
  cropKeyframes: MAX_CROP_KEYFRAMES,
  scenesPerClip: MAX_SCENES,
} as const;

/** Reject oversized edits before saving; never silently truncate a creator's work. */
export function transcriptLimitError(cues: readonly Cue[]): string | undefined {
  if (cues.length > PROJECT_LIMITS.cues)
    return `A project can contain up to ${PROJECT_LIMITS.cues.toLocaleString("en-US")} captions. Use a shorter transcript or remove some captions first.`;
  const isLong = (text: string) =>
    text.length > PROJECT_LIMITS.captionCharacters;
  for (const [index, { text, translated = {} }] of cues.entries()) {
    const language = Object.entries(translated).find(([, text]) =>
      isLong(text),
    )?.[0];
    if (isLong(text) || language)
      return `Caption ${index + 1}${isLong(text) ? "" : ` in ${language}`} exceeds ${PROJECT_LIMITS.captionCharacters.toLocaleString("en-US")} characters. Split or shorten it before continuing.`;
  }
}

export function projectLimitError(
  project: Pick<
    Project,
    | "cues"
    | "clips"
    | "analyses"
    | "bleeps"
    | "chapters"
    | "duration"
    | "cropKeyframes"
    | "cropScenes"
    | "splitKeyframes"
    | "splitScenes"
  >,
): string | undefined {
  const transcriptError = transcriptLimitError(project.cues);
  if (transcriptError) return transcriptError;
  if (project.clips.length > PROJECT_LIMITS.clips)
    return `A project can contain up to ${PROJECT_LIMITS.clips.toLocaleString("en-US")} clips. Delete some clips before adding more.`;
  if ((project.analyses?.length ?? 0) > PROJECT_LIMITS.analysisRuns)
    return `A project can retain up to ${PROJECT_LIMITS.analysisRuns.toLocaleString("en-US")} AI analyses. Start a new project before running another analysis.`;
  if ((project.bleeps?.length ?? 0) > PROJECT_LIMITS.bleeps)
    return `A project can hold up to ${PROJECT_LIMITS.bleeps.toLocaleString("en-US")} words that you have bleeped one by one. Add the ones that come often to the list in Sound instead.`;
  if ((project.chapters?.length ?? 0) > PROJECT_LIMITS.chapters)
    return `A project can have up to ${PROJECT_LIMITS.chapters} chapters. Remove some before you add more.`;
  const motionError = movementError(project, project.duration);
  if (motionError) return `Project focus: ${motionError}`;
  for (const [index, clip] of project.clips.entries()) {
    const error = movementError(clip.appearance, project.duration);
    if (error) return `Clip ${index + 1} focus: ${error}`;
  }
  for (const [runIndex, run] of (project.analyses ?? []).entries()) {
    for (const [clipIndex, clip] of run.clips.entries()) {
      const error = movementError(clip.appearance, project.duration);
      if (error)
        return `Analysis ${runIndex + 1}, clip ${clipIndex + 1} focus: ${error}`;
    }
  }
}
