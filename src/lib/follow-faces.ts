import { applyAppearance, projectForClip } from "./appearance";
import { momentsOf } from "./cuts";
import { planFraming, type FramingPlan } from "./face-framing";
import type { FaceFramingProgress } from "./face-framing-job";
import type { People } from "./people";
import { speechIn } from "./speaker-framing";
import { ASPECTS, type Clip, type CropKeyframe, type Project } from "./types";

/** Focus points that were planned here, and not changed by hand since. */
const planned = new WeakSet<readonly CropKeyframe[]>();

/** Why the crop of a clip cannot follow anybody, or nothing if it can. */
export function cannotFollow(
  project: Project,
  clip: Clip | undefined,
  hasSource: boolean,
): string | undefined {
  if (project.demo) return "Import a video to suggest face framing.";
  if (!clip) return "Select a clip to suggest its framing.";
  if (!hasSource) return "Reattach the source video to suggest face framing.";
  return nothingToFollow(projectForClip(project, clip));
}

/** Why settings leave no room for a crop to move, if they do. */
export function nothingToFollow({
  aspect,
  cropZoom = 100,
  frameMode = "fill",
  width,
  height,
}: Project): string | undefined {
  if (frameMode !== "fill")
    return "Choose Fill frame for this clip to suggest a moving crop.";
  if (cropZoom <= 100 && Math.abs(width / height - ASPECTS[aspect]) < 0.001)
    return "This clip already shows the full source. Choose a different aspect ratio to crop it.";
}

type Framed = { project: Project; clip: Clip };
/** Whether two clips are framed the same way, whatever else is different. */
export function framedAlike(a: Framed, b: Framed): boolean {
  const framing = ({ project, clip }: Framed) => {
    const {
      aspect,
      cropKeyframes = [],
      cropX,
      cropY = 50,
      cropZoom = 100,
      frameMode = "fill",
      ...styled
    } = projectForClip(project, clip);
    return JSON.stringify([
      [styled.id, styled.width, styled.height, styled.duration],
      [clip.id, momentsOf(clip)],
      [aspect, frameMode, cropZoom, cropX, cropY, cropKeyframes],
    ]);
  };
  return framing(a) === framing(b);
}

/**
 * Where to point the crop of a clip whose people are known. There can be too
 * much going on for that.
 */
export function framingFor(
  project: Project,
  clip: Clip,
  people: Pick<People, "sights">,
): FramingPlan | undefined {
  const { aspect, cropZoom, cropX, cropY } = projectForClip(project, clip);
  const plan = planFraming(
    people.sights(momentsOf(clip)),
    {
      sourceWidth: project.width,
      sourceHeight: project.height,
      aspect,
      zoom: (cropZoom ?? 100) / 100,
      rest: { x: cropX, y: cropY ?? 50 },
    },
    speechIn(project, clip),
  );
  if (plan) planned.add(plan.points);
  return plan;
}

/**
 * Lets the crop of some clips follow faces, and counts those that do. The
 * project stays the same if all of them did before.
 */
export function followFaces(
  project: Project,
  clips: readonly Clip[],
  people: Pick<People, "sights">,
): { project: Project; followed: number } {
  let followed = 0;
  const next = clips.reduce((framed, clip) => {
    const points = framingFor(project, clip, people)?.points;
    if (!points?.length) return framed;
    followed++;
    const { cropKeyframes } = projectForClip(project, clip);
    return JSON.stringify(cropKeyframes) === JSON.stringify(points)
      ? framed
      : applyAppearance(framed, { cropKeyframes: points }, clip.id);
  }, project);
  return { project: next, followed };
}

/**
 * Keeps following faces when the shape or the zoom of a clip has changed. Other
 * people may fit into the picture then, or not anymore.
 */
export function followAgain(
  before: Project,
  after: Project,
  people?: Pick<People, "knows" | "sights">,
): Project {
  if (!people) return after;
  const earlier = new Map(before.clips.map((clip) => [clip.id, clip]));
  const clips = after.clips.filter((clip) => {
    const was = projectForClip(before, earlier.get(clip.id));
    const is = projectForClip(after, clip);
    return (
      was.cropKeyframes &&
      planned.has(was.cropKeyframes) &&
      (was.aspect !== is.aspect ||
        was.cropZoom !== is.cropZoom ||
        was.frameMode !== is.frameMode) &&
      !cannotFollow(after, clip, true) &&
      people.knows(momentsOf(clip))
    );
  });
  return followFaces(after, clips, people).project;
}

/** What a search for faces is doing. */
export const describeSearch = ({ stage, done, total }: FaceFramingProgress) =>
  stage === "loading"
    ? "Loading the face model…"
    : `Looking for faces… ${Math.floor((done / Math.max(1, total)) * 100)}%`;

/** What a plan does, one thing at a time. */
export function describeFraming({
  people,
  switches,
  cuts,
  seconds,
  empty,
}: FramingPlan): string[] {
  const times = (count: number) => (count === 1 ? "once" : `${count} times`);
  const notes: string[] = [];
  if (people === 1)
    notes.push("The crop stays with whoever is there, and follows along.");
  if (people > 1)
    notes.push(
      `Up to ${people} people are there at once. ${
        switches
          ? `The crop turns ${times(switches)}, to whoever seems to talk.`
          : "They fit into one picture, or one of them does all the talking."
      }`,
    );
  if (cuts)
    notes.push(
      `The camera changes ${times(cuts)} in this clip, and the crop with it.`,
    );
  if (people && empty >= 0.5)
    notes.push(
      `Nobody is found for ${Math.round(empty)} of ${Math.round(seconds)} seconds. The crop goes back to where it was aimed by hand.`,
    );
  return notes;
}
