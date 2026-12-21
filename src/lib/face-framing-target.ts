import { projectForClip } from "./appearance";
import { cropFocusAtTime } from "./crop-motion";
import { faceFramingInputError } from "./face-framing";
import { distinctSpeakers, speakerSegmentsFromWords } from "./speaker-framing";
import { ASPECTS, type Clip, type Project } from "./types";
import type { FaceFramingInput } from "./face-framing-protocol";

export type FaceFramingTarget = {
  project: Project;
  clip: Clip;
  sourceBlob: Blob;
  editorEpoch: number;
  input: FaceFramingInput;
};

export function faceFramingUnavailableReason(
  project: Project,
  clip: Clip | undefined,
  sourceBlob: Blob | undefined,
): string | undefined {
  if (project.demo) return "Import a video to suggest face framing.";
  if (!clip) return "Select a clip to suggest its framing.";
  if (!sourceBlob) return "Reattach the source video to suggest face framing.";
  const effective = projectForClip(project, clip);
  if (effective.frameMode === "fit" || effective.frameMode === "split")
    return "Choose Fill frame for this clip to suggest a moving crop.";
  if (
    (effective.cropZoom ?? 100) <= 100 &&
    Math.abs(project.width / project.height - ASPECTS[effective.aspect]) < 0.001
  )
    return "This clip already shows the full source. Choose a different aspect ratio to crop it.";
  return faceFramingInputError(
    framingInput(effective, clip, sourceBlob, project.words),
  );
}

function framingInput(
  project: Project,
  clip: Clip,
  sourceBlob: Blob,
  words?: Project["words"],
): FaceFramingInput {
  const turns = speakerSegmentsFromWords(words, clip.start, clip.end);
  const zoom = (project.cropZoom ?? 100) / 100;
  return {
    ...(zoom > 1 ? { zoom } : {}),
    ...(distinctSpeakers(turns) >= 2 ? { speakers: turns } : {}),
    sourceBlob,
    start: clip.start,
    end: clip.end,
    sourceDuration: project.duration,
    sourceWidth: project.width,
    sourceHeight: project.height,
    aspect: project.aspect,
    currentFocus: cropFocusAtTime(project, clip.start),
  };
}

export function captureFaceFramingTarget(
  project: Project,
  clip: Clip,
  sourceBlob: Blob,
  editorEpoch: number,
): FaceFramingTarget {
  const error = faceFramingUnavailableReason(project, clip, sourceBlob);
  if (error) throw new Error(error);
  const effective = projectForClip(project, clip);
  return {
    project: {
      ...effective,
      cropKeyframes: effective.cropKeyframes?.map((point) => ({ ...point })),
    },
    clip: structuredClone(clip),
    sourceBlob,
    editorEpoch,
    input: framingInput(effective, clip, sourceBlob, project.words),
  };
}

/** Only geometry/source ownership matters; unrelated captions and names may change. */
export function faceFramingTargetIsCurrent(
  target: FaceFramingTarget,
  project: Project | null,
  sourceBlob: Blob | undefined,
  editorEpoch: number,
  selectedId: string | null = target.clip.id,
) {
  if (
    !project ||
    project.id !== target.project.id ||
    editorEpoch !== target.editorEpoch ||
    sourceBlob !== target.sourceBlob ||
    selectedId !== target.clip.id
  )
    return false;
  const clip = project.clips.find((entry) => entry.id === target.clip.id);
  if (!clip || clip.start !== target.clip.start || clip.end !== target.clip.end)
    return false;
  const current = projectForClip(project, clip);
  const original = target.project;
  if (
    current.demo !== original.demo ||
    current.width !== original.width ||
    current.height !== original.height ||
    current.duration !== original.duration ||
    current.aspect !== original.aspect ||
    (current.frameMode ?? "fill") !== (original.frameMode ?? "fill") ||
    (current.cropZoom ?? 100) !== (original.cropZoom ?? 100) ||
    current.cropX !== original.cropX ||
    (current.cropY ?? 50) !== (original.cropY ?? 50)
  )
    return false;
  const points = current.cropKeyframes ?? [];
  const oldPoints = original.cropKeyframes ?? [];
  return (
    points.length === oldPoints.length &&
    points.every((point, index) => {
      const old = oldPoints[index];
      return point.time === old.time && point.x === old.x && point.y === old.y;
    })
  );
}
