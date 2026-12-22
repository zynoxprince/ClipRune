import { applyAppearance, projectForClip } from "./appearance";
import { HEADLINE_DEFAULTS } from "./overlay-render";
import {
  isWide,
  type Aspect,
  type Project,
  type VisualSettings,
} from "./types";

type Sizes = Pick<VisualSettings, "fontSize" | "headlineSize">;

/** Text sizes are shares of the width, so wide videos need smaller ones. */
const WIDE_TEXT = 0.6;
/** The size of letters whose setting is the same for all shapes. */
export const letterSize = (size: number, aspect: Aspect) =>
  isWide(aspect) ? size * WIDE_TEXT : size;
/** The shape that templates are made for. */
export const UPRIGHT: Aspect = "9:16";

const sizesOf = ({
  fontSize,
  headlineSize = HEADLINE_DEFAULTS.size,
}: Project): Sizes => ({ fontSize, headlineSize });

/** What has to change for texts to look in one shape as they do in another. */
export function sizesIn(
  aspect: Aspect,
  sizes: Partial<Sizes>,
  from: Aspect,
): Partial<Sizes> {
  if (isWide(aspect) === isWide(from)) return {};
  const scale = isWide(aspect) ? WIDE_TEXT : 1 / WIDE_TEXT;
  const fitted: Partial<Sizes> = {};
  for (const key of ["fontSize", "headlineSize"] as const) {
    const size = sizes[key];
    // Stays within the limits of the sliders for it.
    if (size !== undefined)
      fitted[key] =
        Math.round(Math.max(3, Math.min(12, size * scale)) * 10) / 10;
  }
  return fitted;
}
/** The same for all texts that a project or clip has. */
export const textsIn = (aspect: Aspect, styled: Project) =>
  sizesIn(aspect, sizesOf(styled), styled.aspect);

/** Another shape for every clip, or for one, with texts as big as before. */
export function changeShape(
  project: Project,
  aspect: Aspect,
  clipId?: string,
): Project {
  if (clipId) {
    const clip = project.clips.find(({ id }) => id === clipId);
    const texts = textsIn(aspect, projectForClip(project, clip));
    return applyAppearance(project, { aspect, ...texts }, clipId);
  }
  const next = {
    ...applyAppearance(project, { aspect }),
    ...textsIn(aspect, project),
  };
  next.clips = next.clips.map((clip, index) => {
    // Clips can have a shape and text sizes of their own.
    const was = projectForClip(project, project.clips[index]);
    const is = sizesOf(projectForClip(next, clip));
    const texts = { ...sizesOf(was), ...textsIn(aspect, was) };
    return texts.fontSize === is.fontSize &&
      texts.headlineSize === is.headlineSize
      ? clip
      : { ...clip, appearance: { ...clip.appearance, ...texts } };
  });
  return next;
}

/** A style for every clip, or for one, whose texts fit the shape of each. */
export function applyStyle(
  project: Project,
  style: Partial<VisualSettings>,
  /** The shape it was made for. Old presets do not know theirs. */
  from: Aspect | undefined,
  clipId?: string,
): Project {
  const textsFor = (aspect: Aspect) =>
    from ? sizesIn(aspect, style, from) : {};
  if (clipId) {
    const clip = project.clips.find(({ id }) => id === clipId);
    const { aspect } = projectForClip(project, clip);
    return applyAppearance(project, { ...style, ...textsFor(aspect) }, clipId);
  }
  const next = applyAppearance(project, {
    ...style,
    ...textsFor(project.aspect),
  });
  next.clips = next.clips.map((clip) => {
    const aspect = clip.appearance?.aspect;
    if (!aspect || isWide(aspect) === isWide(project.aspect)) return clip;
    const { fontSize, headlineSize } = style;
    const texts = from ? { fontSize, headlineSize, ...textsFor(aspect) } : {};
    return { ...clip, appearance: { ...clip.appearance, ...texts } };
  });
  return next;
}
