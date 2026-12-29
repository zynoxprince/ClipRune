import { SCENE_KEYS } from "./scenes";
import { SOUND_KEYS } from "./sound-settings";
import type { Clip, Project, VisualSettings } from "./types";

/** Settings can belong to one clip, separately for picture and sound. */
export type SettingsKind = "picture" | "sound";
const SOUND: ReadonlySet<string> = new Set(SOUND_KEYS);

export function projectForClip<Styled extends Partial<Project>>(
  project: Styled,
  clip?: Pick<Clip, "appearance">,
): Styled {
  if (!clip?.appearance) return project;
  const overrides = Object.fromEntries(
    Object.entries(clip.appearance).filter(([, value]) => value !== undefined),
  );
  return { ...project, ...overrides };
}
/** What follows one shot, and is no style that others could have. */
const TRACKS = ["cropKeyframes", "splitKeyframes"] as const;
type Tracks = Partial<Pick<VisualSettings, (typeof TRACKS)[number]>>;
/**
 * Whether a clip could leave this to its project. What is seen when is up to
 * the clip, and so are focus points, unless the project has some as well.
 */
function isShared(key: string, project: Tracks) {
  const track = TRACKS.find((name) => name === key);
  if (track) return !!project[track]?.length;
  return !SCENE_KEYS.some((name) => name === key);
}
/** What a clip decides for itself, or undefined where it follows the project. */
export function ownSettings(
  clip: Clip | undefined,
  kind: SettingsKind,
  project: Tracks,
): Partial<VisualSettings> | undefined {
  const own = Object.entries(clip?.appearance ?? {}).filter(
    ([key]) => isShared(key, project) && SOUND.has(key) === (kind === "sound"),
  );
  return own.length ? Object.fromEntries(own) : undefined;
}
/** What is left once a clip follows the project again. */
export function withoutOwnSettings(
  clip: Clip | undefined,
  kind: SettingsKind,
  project: Tracks,
): Partial<VisualSettings> | undefined {
  const own = ownSettings(clip, kind, project) ?? {};
  const left = Object.entries(clip?.appearance ?? {}).filter(
    ([key]) => !Object.hasOwn(own, key),
  );
  return left.length ? Object.fromEntries(left) : undefined;
}
const MOVEMENT = [...TRACKS, ...SCENE_KEYS] as const;
type Movement = (typeof MOVEMENT)[number];
const isMovement = (key: string) => MOVEMENT.some((name) => name === key);
export const hasOwnStyle = (own: Partial<VisualSettings> = {}) =>
  Object.keys(own).some((key) => !isMovement(key));
/** Settings without anything that follows one shot. */
export const styleOnly = (
  settings: Partial<VisualSettings>,
): Omit<Partial<VisualSettings>, Movement> =>
  Object.fromEntries(
    Object.entries(settings).filter(([key]) => !isMovement(key)),
  );
/** What moves in the layout of these settings, and what that is called. */
export const movementIn = ({
  frameMode,
}: Pick<VisualSettings, "frameMode">): (typeof TRACKS)[number] =>
  frameMode === "split" ? "splitKeyframes" : "cropKeyframes";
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
