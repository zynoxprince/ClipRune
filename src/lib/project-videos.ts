import { videosIn } from "./excerpts";
import { movesFor, placeOf, type Arrangement, type Range } from "./moves";
import { nameOf, partRanges } from "./parts";
import { clipsWithout, type NewcomersAs } from "./rearrange";
import { sourceWord, type Project } from "./types";

/** What some videos of a project are called, or how many they are. */
export function nameVideos(
  { parts = [], ...project }: Pick<Project, "parts" | "audioOnly">,
  only: readonly number[],
): string {
  const names = only.map((part) => `“${nameOf(parts[part].name)}”`);
  return names.length > 2
    ? `${names.length} ${sourceWord(project)}s`
    : names.join(" and ");
}

/** Stretches of a source in words: its videos, or a voice in some of them. */
export function nameStretches(
  project: Pick<Project, "parts" | "duration" | "audioOnly">,
  stretches: readonly Range[],
): {
  /** To go on with in a sentence, */
  names: string;
  /** or to begin one with, together with what it has or not. */
  subject: string;
  isOne: boolean;
  /** Whether some of it is only a part of a video. */
  hasVoice: boolean;
} {
  const videos = project.parts ? videosIn(project, stretches) : [];
  const hasVoice = stretches.length > videos.length;
  const names = [
    ...(videos.length ? [nameVideos(project, videos)] : []),
    ...(hasVoice ? ["your voice-over"] : []),
  ].join(" and ");
  const isOne = videos.length + Number(hasVoice) === 1;
  return {
    names,
    subject: `${names.charAt(0).toUpperCase()}${names.slice(1)} ${isOne ? "has" : "have"}`,
    isOne,
    hasVoice,
  };
}

/** What has been done with the videos of a project, in words. */
export function describeChange(
  before: Project,
  after: Project,
  order: Arrangement,
  as: NewcomersAs,
): string {
  const word = sourceWord(before);
  const some = (count: number) =>
    count === 1 ? `one ${word}` : `${count} ${word}s`;
  const added = order.filter((item) => typeof item !== "number").length;
  if (!added) {
    const leftOut = partRanges(before).length - order.length;
    return leftOut
      ? `Left out ${some(leftOut)}.`
      : `Your ${word}s are in another order now.`;
  }
  const longer =
    typeof as === "object" && after.clips.find(({ id }) => id === as.partOf);
  if (longer) return `Added ${some(added)} to “${longer.title}”.`;
  const old = new Set(before.clips.map(({ id }) => id));
  const made = after.clips.filter(({ id }) => !old.has(id)).length;
  if (made < added) return `Added ${some(added)}.`;
  return `Added ${some(added)}, with a clip ${added === 1 ? "of its own" : "for each of them"}.`;
}

/** What goes away together with the videos that are left out, if anything. */
export function describeLoss(project: Project, order: Arrangement): string {
  const moves = movesFor(project, order);
  const said = project.cues.some(
    ({ start, end }) => !placeOf(moves, (start + end) / 2),
  );
  const { length } = clipsWithout(project, order);
  const lost = [
    ...(said ? ["its captions"] : []),
    ...(length ? [length === 1 ? "one clip" : `${length} clips`] : []),
  ];
  return lost.length
    ? `What you leave out takes ${lost.join(" and ")} with it.`
    : "";
}
