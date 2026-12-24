import { applyAppearance } from "./appearance";
import { withoutLanguage, withTranslation } from "./caption-languages";
import { withoutWordsIn } from "./clip-languages";
import type { LanguageName } from "./languages";
import { clipLines, withTranslatedLines } from "./translate-clips";
import { saidByRun } from "./translation";
import type {
  CaptionLanguage,
  Clip,
  Project,
  TranslationRun,
  VisualSettings,
} from "./types";

/** A project that is seen in one more language, by itself or not. */
export function showTranslation(
  project: Project,
  language: LanguageName,
  /** What captions and lines of clips say in it, by their ids. */
  texts: ReadonlyMap<string, string>,
  { both }: { both: boolean },
): Project {
  const cues = withTranslation(project.cues, language, texts);
  const clips = withTranslatedLines(project.clips, language, texts);
  const next = { ...project, cues, clips };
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

/** Everything in a project that can say something in another language. */
export const allLines = ({ cues, clips }: Pick<Project, "cues" | "clips">) => [
  ...clipLines(clips),
  ...cues,
];
/** Whether a saved translation says anything that is not there already. */
export function saysMore(
  project: Pick<Project, "cues" | "clips">,
  run: TranslationRun,
): boolean {
  const { cues, clips } = project;
  const texts = saidByRun(run, allLines(project));
  const wordsOf = ({ translated }: Clip) =>
    JSON.stringify(translated?.[run.language]);
  return (
    cues.some(
      ({ id, translated }) =>
        texts.has(id) && translated?.[run.language] !== texts.get(id),
    ) ||
    withTranslatedLines(clips, run.language, texts).some(
      (clip, at) => clip !== clips[at] && wordsOf(clip) !== wordsOf(clips[at]),
    )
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
    clips: withoutWordsIn(project.clips, language).map((clip) => {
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
