import { SOUND_KEYS } from "./sound-mix";
import type { Clip, Project, VisualSettings } from "./types";

/** Settings can belong to one clip, separately for picture and sound. */
export type SettingsKind = "picture" | "sound";
const SOUND: ReadonlySet<string> = new Set(SOUND_KEYS);

export function projectForClip(project: Project, clip?: Clip): Project {
  if (!clip?.appearance) return project;
  const overrides = Object.fromEntries(
    Object.entries(clip.appearance).filter(([, value]) => value !== undefined),
  );
  return { ...project, ...overrides };
}
/** What a clip decides for itself, or undefined where it follows the project. */
export function ownSettings(
  clip: Clip | undefined,
  kind: SettingsKind,
): Partial<VisualSettings> | undefined {
  const own = Object.entries(clip?.appearance ?? {}).filter(
    ([key]) => SOUND.has(key) === (kind === "sound"),
  );
  return own.length ? Object.fromEntries(own) : undefined;
}
/** Focus points follow one shot, so they are not a style of their own. */
export const hasOwnStyle = (own: Partial<VisualSettings> = {}) =>
  Object.keys(own).some((key) => key !== "cropKeyframes");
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
