import { untranslated } from "./caption-languages";
import { ownLanguages, type BatchVideo } from "./export-shapes";
import type { LanguageName } from "./languages";
import { wordsIn } from "./translate-captions";
import { clipLines } from "./translate-clips";
import type { Clip, Cue, Project } from "./types";

/** What nobody has translated into a language in which it would be seen. */
export type Missing = { language: LanguageName; lines: Cue[] };

/** What these videos say, or bring along, that is not in their language yet. */
export function missingIn(
  project: Project,
  videos: readonly BatchVideo[],
): Missing[] {
  const clips = new Map<LanguageName, Map<string, Clip>>();
  for (const { clip, language } of videos)
    for (const name of language ? [language] : ownLanguages(project, clip))
      if (name !== "original")
        clips.set(name, (clips.get(name) ?? new Map()).set(clip.id, clip));
  return [...clips].flatMap(([language, byId]) => {
    const shown = { cues: project.cues, clips: [...byId.values()] };
    const said = wordsIn(shown, { onlyClips: true }).captions;
    const lines = untranslated([...said, ...clipLines(shown.clips)], language);
    return lines.length ? [{ language, lines }] : [];
  });
}
