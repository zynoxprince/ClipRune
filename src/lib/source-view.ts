import { ASPECTS, createProject, type Aspect, type Project } from "./types";

/** The shape of a frame in which most of a picture can be seen. */
export function frameFor({
  width,
  height,
}: Pick<Project, "width" | "height">): Aspect {
  const wideness = (aspect: Aspect) =>
    Math.abs(Math.log((ASPECTS[aspect] * height) / width));
  return (Object.keys(ASPECTS) as Aspect[]).reduce((best, aspect) =>
    wideness(aspect) < wideness(best) ? aspect : best,
  );
}

/**
 * What there is to see in the source itself: the whole picture, without
 * anything that somebody has put on it. A sound shows its card.
 */
export function sourceView(project: Project): Project {
  const { name, duration, fileName, width, height, audioOnly } = project;
  const plain = createProject(name, duration, fileName, width, height);
  if (audioOnly) {
    const { cues, clips } = plain;
    return { ...project, cues, clips, broll: undefined };
  }
  return { ...plain, aspect: frameFor(project), frameMode: "fit" };
}
