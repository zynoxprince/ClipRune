import { projectForClip } from "./appearance";
import { nameOfLanguage, secondLanguage } from "./caption-languages";
import { clipInLanguage, languagesIn, shownLanguage } from "./clip-languages";
import { fileLanguage } from "./clip-subtitles";
import { HEAD_HEIGHT } from "./crop-motion";
import { languageOf } from "./languages";
import { planAgain, type Seen } from "./direct-views";
import { safeName } from "./media";
import { cardSize } from "./picture-area";
import { aimAgain } from "./reframe";
import { textsIn } from "./text-sizes";
import {
  ASPECTS,
  isWide,
  type Aspect,
  type CaptionLanguage,
  type Clip,
  type Project,
} from "./types";

export const SHAPES: readonly { aspect: Aspect; label: string }[] = [
  { aspect: "9:16", label: "Vertical" },
  { aspect: "4:5", label: "Portrait" },
  { aspect: "1:1", label: "Square" },
  { aspect: "16:9", label: "Wide" },
];
/** "own" is the shape that a clip was edited in. */
export type ShapeChoice = "own" | Aspect;
/** "own" is how a clip was edited, which can be in two languages at once. */
export type LanguageChoice = "own" | CaptionLanguage;

/** The same clip in another shape, changed only where it would look wrong. */
export function clipInShape(
  project: Project,
  clip: Clip,
  aspect: Aspect,
): Clip {
  const styled = projectForClip(project, clip);
  if (styled.aspect === aspect) return clip;
  const appearance: Clip["appearance"] = {
    ...clip.appearance,
    aspect,
    ...textsIn(aspect, styled),
  };
  const fills = (styled.frameMode ?? "fill") === "fill";
  if (fills && project.height > project.width) {
    const aimed = styled.cropY !== undefined || styled.cropKeyframes?.length;
    // A wide frame has room for a strip of a tall video, hardly for a face.
    if (isWide(aspect)) {
      appearance.frameMode = "fit";
      appearance.frameBackground = "blur";
    } else if (!aimed && ASPECTS[aspect] > project.width / project.height)
      appearance.cropY = HEAD_HEIGHT;
  }
  // Where somebody put these fits one shape. The others have their own places.
  for (const place of ["cardPosition", "wavePosition"] as const)
    if (typeof styled[place] === "number") appearance[place] = "auto";
  if (typeof styled.cardSize === "number") {
    // As much bigger or smaller than it would be by itself as it is here.
    const byItself = (settings: Project) =>
      cardSize({ ...settings, cardSize: "auto" });
    const placed = projectForClip(project, { ...clip, appearance });
    const size = (byItself(placed) * styled.cardSize) / byItself(styled);
    appearance.cardSize = Math.round(Math.max(40, Math.min(200, size)));
  }
  // Whatever was in the middle of the picture is there in every shape.
  const shaped = projectForClip(project, { ...clip, appearance });
  return {
    ...clip,
    appearance: { ...appearance, ...aimAgain(styled, shaped) },
  };
}

/** What a clip is seen in as it was edited: one language, or two at once. */
export function ownLanguages(project: Project, clip: Clip): CaptionLanguage[] {
  const styled = projectForClip(project, clip);
  const first = shownLanguage(styled);
  const second = secondLanguage(styled);
  // It can be meant to be in one that nobody has written anything in.
  const isThere = first && languagesIn(project).includes(first);
  return [isThere ? first : "original", ...(second ? [second] : [])];
}

/** One video of a batch: a clip in one shape and in one language. */
export type BatchVideo = {
  key: string;
  clip: Clip;
  aspect: Aspect;
  /** Unless it says the same as in the editor. */
  language?: CaptionLanguage;
};

/** What becomes of a clip: as it was edited first, and nothing twice. */
export function wantedOf(
  project: Project,
  clip: Clip,
  shapes: readonly ShapeChoice[],
  languages: readonly LanguageChoice[] = ["own"],
): Omit<BatchVideo, "clip">[] {
  const { aspect: shape } = projectForClip(project, clip);
  const hasOwnShape = (choice: ShapeChoice) =>
    choice === "own" || choice === shape;
  const aspects = [
    ...(shapes.some(hasOwnShape) ? [shape] : []),
    ...SHAPES.map(({ aspect }) => aspect).filter(
      (aspect) => aspect !== shape && shapes.includes(aspect),
    ),
  ];
  const [spoken, below] = ownLanguages(project, clip);
  const isAsEdited = (choice: LanguageChoice) =>
    choice === "own" || (choice === spoken && !below);
  const said = [
    ...(languages.some(isAsEdited) ? [undefined] : []),
    ...allLanguages(project).filter(
      (language) => !isAsEdited(language) && languages.includes(language),
    ),
  ];
  return said.flatMap((language) =>
    aspects.map((aspect) => ({
      key: [clip.id, aspect, ...(language ? [language] : [])].join(" "),
      aspect,
      ...(language && { language }),
    })),
  );
}
const allLanguages = (project: Project): CaptionLanguage[] => [
  "original",
  ...languagesIn(project),
];
/**
 * The videos of one clip. One that follows faces does so in every shape, if it
 * is known who is there, and looks closer at what happens in it.
 */
export function videosOf(
  project: Project,
  clip: Clip,
  shapes: readonly ShapeChoice[],
  seen: Seen = {},
  languages?: readonly LanguageChoice[],
): BatchVideo[] {
  const alone = (only: Clip) => ({ ...project, clips: [only] });
  return wantedOf(project, clip, shapes, languages).map((video) => {
    const { aspect, language } = video;
    const said = language ? clipInLanguage(clip, language) : clip;
    const shaped = alone(clipInShape(project, said, aspect));
    return { ...video, clip: planAgain(alone(said), shaped, seen).clips[0] };
  });
}

/** What the videos of a clip can differ in. */
export type Several = { shapes: boolean; languages: boolean };
/** What tells one of them from the others. */
export function tellApart(
  project: Project,
  { clip, aspect, language }: BatchVideo,
  { shapes, languages }: Several,
): string[] {
  const seen = language ? [language] : ownLanguages(project, clip);
  const names = seen.map((name) => nameIn(project, name)).join(" + ");
  return [...(shapes ? [aspect] : []), ...(languages ? [names] : [])];
}
/** The language of those who talk has a name, too, as far as it is known. */
export function nameIn(
  project: Pick<Project, "cues" | "clips">,
  language: CaptionLanguage,
): string {
  const spoken = language === "original" && languageOf(project.cues);
  // Somebody may have translated a few foreign words into it.
  const isClear = spoken && !languagesIn(project).includes(spoken);
  return nameOfLanguage(isClear ? spoken : language);
}

/** What a video is called when it is saved, without its extension. */
export const videoName = (
  project: Pick<Project, "cues" | "clips">,
  { clip, language }: Pick<BatchVideo, "clip" | "language">,
  /** Where a clip has several of them. */
  shape?: Aspect,
) =>
  safeName(clip.title) +
  (shape ? ` ${shape.replace(":", "x")}` : "") +
  // Like the files with its captions and its post in this language.
  (language ? `.${fileLanguage(project, language)}` : "");

/** Numbers keep the videos of a clip together, and clips in their order. */
export const numberedName = (
  number: number,
  ...video: Parameters<typeof videoName>
) => `${String(number).padStart(2, "0")} - ${videoName(...video)}`;

/** What can be chosen for these clips. */
export function shapeChoices(project: Project, clips: readonly Clip[]) {
  const used = new Set(
    clips.map((clip) => projectForClip(project, clip).aspect),
  );
  const [own] = used;
  return used.size === 1
    ? { own, others: SHAPES.filter(({ aspect }) => aspect !== own) }
    : { others: SHAPES };
}
/** The same for languages. There is nothing to choose if there is only one. */
export function languageChoices(project: Project, clips: readonly Clip[]) {
  const used = new Map(
    clips.map((clip) => {
      const own = ownLanguages(project, clip);
      return [own.join(" "), own] as const;
    }),
  );
  const [own] = used.values();
  const all = allLanguages(project);
  if (used.size !== 1) return { others: all };
  const isOwn = (language: CaptionLanguage) =>
    own.length === 1 && own[0] === language;
  return { own, others: all.filter((language) => !isOwn(language)) };
}
