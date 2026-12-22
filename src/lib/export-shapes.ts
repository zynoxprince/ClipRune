import { projectForClip } from "./appearance";
import { HEAD_HEIGHT } from "./crop-motion";
import { followAgain } from "./follow-faces";
import { safeName } from "./media";
import type { People } from "./people";
import { cardSize } from "./picture-area";
import { aimAgain } from "./reframe";
import { textsIn } from "./text-sizes";
import { ASPECTS, isWide, type Aspect, type Clip, type Project } from "./types";

export const SHAPES: readonly { aspect: Aspect; label: string }[] = [
  { aspect: "9:16", label: "Vertical" },
  { aspect: "4:5", label: "Portrait" },
  { aspect: "1:1", label: "Square" },
  { aspect: "16:9", label: "Wide" },
];
/** "own" is the shape that a clip was edited in. */
export type ShapeChoice = "own" | Aspect;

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

/** One video of a batch: a clip in one shape. */
export type BatchVideo = { key: string; clip: Clip; aspect: Aspect };

/**
 * The videos of one clip: its own shape first, and none of them twice. A clip
 * that follows faces does so in every shape, if it is known who is there.
 */
export function videosOf(
  project: Project,
  clip: Clip,
  shapes: readonly ShapeChoice[],
  people?: Pick<People, "knows" | "sights">,
): BatchVideo[] {
  const own = projectForClip(project, clip).aspect;
  const others = SHAPES.map(({ aspect }) => aspect).filter(
    (aspect) => aspect !== own && shapes.includes(aspect),
  );
  const first = shapes.includes("own") || shapes.includes(own) ? [own] : [];
  const alone = (only: Clip) => ({ ...project, clips: [only] });
  return [...first, ...others].map((aspect) => {
    const shaped = alone(clipInShape(project, clip, aspect));
    return {
      key: `${clip.id} ${aspect}`,
      clip: followAgain(alone(clip), shaped, people).clips[0],
      aspect,
    };
  });
}

/** What a video is called when it is saved, without its extension. */
export const videoName = (clip: Clip, shape?: Aspect) =>
  `${safeName(clip.title)}${shape ? ` ${shape.replace(":", "x")}` : ""}`;

/** Numbers keep the videos of a clip together, and clips in their order. */
export const numberedName = (number: number, clip: Clip, shape?: Aspect) =>
  `${String(number).padStart(2, "0")} - ${videoName(clip, shape)}`;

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
