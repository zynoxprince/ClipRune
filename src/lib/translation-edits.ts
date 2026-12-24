import { applyAppearance } from "./appearance";
import { withoutLanguage, withTranslation } from "./caption-languages";
import type { LanguageName } from "./languages";
import type { CaptionLanguage, Project, VisualSettings } from "./types";

/** A project whose captions are seen in one more language, by itself or not. */
export function showTranslation(
  project: Project,
  language: LanguageName,
  /** What they say in it, by their ids. */
  texts: ReadonlyMap<string, string>,
  { both }: { both: boolean },
): Project {
  const cues = withTranslation(project.cues, language, texts);
  const next = { ...project, cues };
  const { captionLanguage = "original", captionSecond = "none" } = project;
  const seen: readonly CaptionLanguage[] =
    captionSecond === "none" ? [] : [captionLanguage, captionSecond];
  // Whichever of them is the large one stays it.
  if (both && seen.includes(language)) return next;
  return applyAppearance(
    next,
    both
      ? { captionLanguage: "original", captionSecond: language }
      : { captionLanguage: language, captionSecond: "none" },
  );
}

type Choice = Partial<
  Pick<VisualSettings, "captionLanguage" | "captionSecond">
>;
/** Shows captions in a language. If it was seen below, both change places. */
export const captionsIn = (
  { captionLanguage = "original", captionSecond }: Choice,
  language: CaptionLanguage,
): Choice => ({
  captionLanguage: language,
  ...(language === captionSecond && { captionSecond: captionLanguage }),
});
/** What nobody may ask for anymore, once a language is gone. */
const without = (
  { captionLanguage, captionSecond }: Choice,
  language: LanguageName,
): Choice => ({
  ...(captionLanguage === language && { captionLanguage: undefined }),
  ...(captionSecond === language && { captionSecond: undefined }),
});
/** What changes if nobody has ever translated anything into a language. */
export function withoutTranslation(
  project: Project,
  language: LanguageName,
): Partial<Project> {
  return {
    ...without(project, language),
    cues: withoutLanguage(project.cues, language),
    clips: project.clips.map((clip) => {
      const gone = without(clip.appearance ?? {}, language);
      if (!Object.keys(gone).length) return clip;
      const left = Object.entries(clip.appearance ?? {}).filter(
        ([key]) => !(key in gone),
      );
      return {
        ...clip,
        appearance: left.length ? Object.fromEntries(left) : undefined,
      };
    }),
  };
}
