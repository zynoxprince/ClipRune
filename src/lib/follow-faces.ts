import { applyAppearance, movementIn, projectForClip } from "./appearance";
import { momentsOf } from "./cuts";
import {
  planFraming,
  planSplit,
  type FramingPlan,
  type SplitPlan,
} from "./face-framing";
import type { FaceFramingProgress } from "./face-framing-job";
import { splitPanels } from "./framing";
import type { People } from "./people";
import { pictureRatio, showsAll } from "./picture-area";
import { speechIn } from "./speaker-framing";
import { standingView } from "./split-view";
import type { Clip, Project, VisualSettings } from "./types";

/** Movements that were planned here, and not changed by hand since. */
const planned = new WeakSet<readonly object[]>();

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
export function nothingToFollow(project: Project): string | undefined {
  const { audioOnly, cropZoom = 100, frameMode = "fill" } = project;
  if (audioOnly) return "A recording without video has nobody to follow.";
  if (frameMode === "fit")
    return "Choose Fill frame for this clip to suggest a moving crop, or Split screen for two people.";
  // Half of a frame always leaves something out.
  if (frameMode === "split") return;
  if (cropZoom <= 100 && showsAll(project))
    return frameMode === "card"
      ? "This card shows the whole video. Choose another shape for it to crop it."
      : "This clip already shows the full source. Choose a different aspect ratio to crop it.";
}

type Framed = { project: Project; clip: Clip };
/** Whether two clips are framed the same way, whatever else is different. */
export function framedAlike(a: Framed, b: Framed): boolean {
  const framing = ({ project, clip }: Framed) => {
    const styled = projectForClip(project, clip);
    const { cropX, cropY = 50, cropZoom = 100, frameMode = "fill" } = styled;
    return JSON.stringify([
      [styled.id, styled.width, styled.height, styled.duration],
      [clip.id, momentsOf(clip)],
      [pictureRatio(styled), frameMode, cropZoom, cropX, cropY],
      [styled[movementIn(styled)] ?? [], standingView(styled)],
    ]);
  };
  return framing(a) === framing(b);
}

/** What to change so that a clip follows its people. */
export type Framing = (FramingPlan | SplitPlan) & {
  changes: Partial<VisualSettings>;
};
/**
 * Where to point the crop of a clip whose people are known, or both halves of
 * its split screen. There can be too much going on for that.
 */
export function framingFor(
  project: Project,
  clip: Clip,
  people: Pick<People, "sights">,
): Framing | undefined {
  const styled = projectForClip(project, clip);
  const { cropZoom, cropX, cropY, frameMode } = styled;
  const ratio = pictureRatio(styled);
  const crop = {
    sourceWidth: project.width,
    sourceHeight: project.height,
    ratio,
    zoom: (cropZoom ?? 100) / 100,
    rest: { x: cropX, y: cropY ?? 50 },
  };
  const sights = people.sights(momentsOf(clip));
  const speech = speechIn(project, clip);
  if (frameMode === "split") {
    const [half] = splitPanels(ratio * 1000, 1000);
    const shape = { ...crop, half: half.width / half.height };
    const plan = planSplit(sights, shape, speech);
    if (plan) planned.add(plan.points);
    return plan && { ...plan, changes: { splitKeyframes: plan.points } };
  }
  const plan = planFraming(sights, crop, speech);
  if (plan) planned.add(plan.points);
  return plan && { ...plan, changes: { cropKeyframes: plan.points } };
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
    const framing = framingFor(project, clip, people);
    if (!framing?.points.length) return framed;
    followed++;
    const now = projectForClip(project, clip);
    return JSON.stringify(now[movementIn(now)]) ===
      JSON.stringify(framing.points)
      ? framed
      : applyAppearance(framed, framing.changes, clip.id);
  }, project);
  return { project: next, followed };
}

/**
 * Keeps following faces when the layout, shape or zoom of a clip has changed.
 * Other people may fit into the picture then, or not anymore.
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
    const [from, to] = [movementIn(was), movementIn(is)];
    const [old, kept] = [was[from], from !== to && was[to]];
    return (
      old &&
      planned.has(old) &&
      // Nobody loses what they have aimed by hand in the other layout.
      (!kept || planned.has(kept)) &&
      (pictureRatio(was) !== pictureRatio(is) ||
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
export function describeFraming(
  { people, switches, cuts, seconds, empty, shared }: Omit<Framing, "changes">,
  split = false,
): string[] {
  const times = (count: number) => (count === 1 ? "once" : `${count} times`);
  const notes: string[] = [];
  if (split && people) {
    notes.push(describeSharing({ people, seconds, shared }));
    if (people > 2 && shared)
      notes.push(
        `Up to ${people} people are there at once. Whoever seems to talk is always one of the two.`,
      );
  } else if (people === 1)
    notes.push("The crop stays with whoever is there, and follows along.");
  else if (people > 1)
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

function describeSharing({
  people,
  seconds,
  shared,
}: Pick<Framing, "people" | "seconds" | "shared">) {
  if (people === 1)
    return shared
      ? "The face has one half of the frame, and what is next to it the other."
      : "There is never more than one person at once, who then has the whole frame.";
  if (!shared)
    return "These people are too close together to divide the frame between them, so whoever seems to talk has all of it.";
  return seconds - shared < 0.5
    ? "Two people share the frame all the time."
    : `Two people share the frame for ${Math.round(shared)} of ${Math.round(seconds)} seconds. Whoever is there alone has all of it.`;
}
