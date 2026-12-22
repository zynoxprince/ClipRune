import { recordedProject } from "../../src/lib/recorded-project";
import type { Aspect, Project } from "../../src/lib/types";

/** Where the camera begins: after 1600 pixels of a screen, with 900 more. */
export const CAMERA_AT = 0.64;
export const SHAPES: Aspect[] = ["9:16", "4:5", "1:1", "16:9"];
/** A recording of a screen and a camera, the way it is set up at first. */
export const recorded = (changes: Partial<Project> = {}): Project => ({
  ...recordedProject(
    { duration: 60, width: 2500, height: 900 },
    {
      kind: "both",
      name: "Tutorial",
      cameraAt: CAMERA_AT,
      file: { name: "Tutorial.webm" },
    },
  ),
  ...changes,
});
