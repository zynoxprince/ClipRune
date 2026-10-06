import type { Clip, Project, VisualSettings } from "./types";
export function projectForClip(project: Project, clip?: Clip): Project {
  if (!clip?.appearance) return project;
  const overrides = Object.fromEntries(
    Object.entries(clip.appearance).filter(([, value]) => value !== undefined),
  );
  return { ...project, ...overrides };
}
/** Global changes clear only matching overrides; other clip customizations survive. */
export function applyAppearance(
  project: Project,
  changes: Partial<VisualSettings>,
  clipId?: string,
): Project {
  if (clipId)
    return {
      ...project,
      clips: project.clips.map((clip) =>
        clip.id === clipId
          ? { ...clip, appearance: { ...clip.appearance, ...changes } }
          : clip,
      ),
    };
  const keys = Object.keys(changes) as (keyof VisualSettings)[];
  return {
    ...project,
    ...changes,
    clips: project.clips.map((clip) => {
      if (!clip.appearance) return clip;
      const appearance = { ...clip.appearance };
      for (const key of keys) delete appearance[key];
      return {
        ...clip,
        appearance: Object.keys(appearance).length ? appearance : undefined,
      };
    }),
  };
}
