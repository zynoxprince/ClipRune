import type { Cue, Project } from "./types";

export const PROJECT_LIMITS = {
  cues: 20_000,
  captionCharacters: 20_000,
  clips: 1_000,
  analysisRuns: 1_000,
  projectNameCharacters: 300,
  clipTitleCharacters: 300,
} as const;

/** Reject oversized edits before saving; never silently truncate a creator's work. */
export function transcriptLimitError(cues: readonly Cue[]): string | undefined {
  if (cues.length > PROJECT_LIMITS.cues)
    return `A project can contain up to ${PROJECT_LIMITS.cues.toLocaleString("en-US")} captions. Use a shorter transcript or remove some captions first.`;
  const oversized = cues.findIndex(
    (cue) => cue.text.length > PROJECT_LIMITS.captionCharacters,
  );
  if (oversized >= 0)
    return `Caption ${oversized + 1} exceeds ${PROJECT_LIMITS.captionCharacters.toLocaleString("en-US")} characters. Split or shorten it before continuing.`;
}

export function projectLimitError(
  project: Pick<Project, "cues" | "clips" | "analyses">,
): string | undefined {
  const transcriptError = transcriptLimitError(project.cues);
  if (transcriptError) return transcriptError;
  if (project.clips.length > PROJECT_LIMITS.clips)
    return `A project can contain up to ${PROJECT_LIMITS.clips.toLocaleString("en-US")} clips. Delete some clips before adding more.`;
  if ((project.analyses?.length ?? 0) > PROJECT_LIMITS.analysisRuns)
    return `A project can retain up to ${PROJECT_LIMITS.analysisRuns.toLocaleString("en-US")} AI analyses. Start a new project before running another analysis.`;
}
