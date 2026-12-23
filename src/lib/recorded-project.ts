import { HEAD_HEIGHT } from "./crop-motion";
import { maxExportSeconds } from "./export-settings";
import { SPLIT_FOCUS } from "./framing";
import { across } from "./pictures";
import { PROJECT_LIMITS } from "./project-limits";
import type { Take } from "./recording-session";
import { WIDE_SHAPE } from "./reframe";
import { SCREEN_ONLY } from "./screen-recordings";
import { projectFrom, type SourceFile } from "./source-file";
import { uid, type Clip, type Project } from "./types";

/** For people who want all of a video, with captions and in style. */
export const clipOfAll = ({ name, duration }: Project): Clip => ({
  id: uid(),
  title: name.slice(0, PROJECT_LIMITS.clipTitleCharacters),
  start: 0,
  end: duration,
});

/** The shape of the screen, where a camera's picture is next to it. */
const screenShape = (
  { width, height }: Pick<Project, "width" | "height">,
  cameraAt: number,
) => {
  const shape = (width * cameraAt) / height;
  // The usual one has a name of its own in the settings.
  return Math.abs(shape - WIDE_SHAPE) < 0.01
    ? WIDE_SHAPE
    : Math.round(shape * 10_000) / 10_000;
};

/** Where the view of the camera is aimed until it has found somebody. */
export const CAMERA_AIM = { x: across("camera", 50), y: HEAD_HEIGHT };

/** What suits a recording, so that nothing of it is cut off by accident. */
function layoutOf(
  size: Pick<Project, "width" | "height">,
  { kind, cameraAt }: Pick<Take, "kind" | "cameraAt">,
): Partial<Project> {
  if (kind === "screen") return SCREEN_ONLY;
  if (kind !== "both" || cameraAt === undefined) return {};
  return {
    cameraAt,
    frameMode: "split",
    // All of the screen, and the rest of the frame for whoever talks.
    splitShape: screenShape(size, cameraAt),
    splitX: across("screen", 50),
    splitY: SPLIT_FOCUS.y,
    splitX2: CAMERA_AIM.x,
    splitY2: CAMERA_AIM.y,
    // Alone in the frame, it is rather a person than a part of a screen.
    cropX: CAMERA_AIM.x,
    cropY: CAMERA_AIM.y,
  };
}

/** The project that something becomes which was recorded right here. */
export function recordedProject(
  source: Omit<SourceFile, "media" | "title">,
  take: Pick<Take, "kind" | "name" | "cameraAt" | "script"> & {
    file: { name: string };
  },
): Project {
  const { name, file, script } = take;
  const project = {
    ...projectFrom(source, { name, fileName: file.name }),
    ...layoutOf(source, take),
    ...(script && {
      script: script.slice(0, PROJECT_LIMITS.scriptCharacters),
    }),
  };
  // Whoever just said something wants all of it, not a part.
  return project.duration <= maxExportSeconds(720)
    ? { ...project, clips: [clipOfAll(project)] }
    : project;
}
