import { describe, expect, it } from "vitest";
import { captionSpan } from "../src/lib/caption-render";
import type { Part } from "../src/lib/direct-screen";
import { cropRect, pictureSpan } from "../src/lib/pictures";
import { frameSize } from "../src/lib/reframe";
import {
  aimed,
  stageAlone,
  stageOf,
  type ScreenStage,
} from "../src/lib/screen-stage";
import { createProject, type Project, type Scene } from "../src/lib/types";
import { viewsAt } from "../src/lib/views";
import { CAMERA_AT, recorded, SHAPES } from "./helpers/two-pictures";

const film = (width: number, height: number, changes: Partial<Project> = {}) =>
  ({
    ...createProject("Film", 60, "film.mp4", width, height),
    ...changes,
  }) satisfies Project;
const wide = (changes: Partial<Project> = {}) => film(1_920, 1_080, changes);

/** Which part of the screen a scene shows, in shares of it. */
function shownBy(project: Project, scene: Scene): Part {
  const styled = { ...project, cropScenes: [scene] };
  const [view] = viewsAt(styled, scene.time, frameSize(styled));
  const { pictures, place, focus, zoom } = view;
  const { sx, sy, sw, sh } = cropRect(pictures, styled, place, focus, zoom);
  const span = pictureSpan(pictures, styled.width, focus.x);
  return {
    x: (sx - span.left) / span.width,
    y: sy / styled.height,
    width: sw / span.width,
    height: sh / styled.height,
  };
}
const usually = (project: Project) => shownBy(project, { time: 0 });
/** A part that is as large as it can be from so many times closer. */
function partOf({ most }: ScreenStage, zoom: number, [x, y]: number[]): Part {
  const width = Math.min(1, most.width / zoom);
  const height = Math.min(1, most.height / zoom);
  return { x: x * (1 - width), y: y * (1 - height), width, height };
}

const LAYOUTS: Project["frameMode"][] = ["fit", "fill", "card"];
const VIDEOS: [string, Project][] = [
  ["a wide screen", wide()],
  ["an upright phone", film(1_080, 2_340)],
  ["a very wide screen", film(3_440, 1_440)],
  ["a square window", film(1_000, 1_000)],
  ["a screen next to a camera", recorded({ cropX: 25 })],
];
const EVERY = VIDEOS.flatMap(([name, project]) =>
  LAYOUTS.flatMap((frameMode) =>
    // Both pictures at once leave nothing out, and there is no screen alone.
    project.cameraAt !== undefined && frameMode === "fit"
      ? []
      : SHAPES.map((aspect): [string, Project] => [
          `${name}, ${frameMode} in ${aspect}`,
          { ...project, frameMode, aspect },
        ]),
  ),
);

describe("a screen that has the frame for itself", () => {
  it.each(EVERY)("shows just the part that was chosen: %s", (_, project) => {
    const stage = stageAlone(project);
    expect(stage.closest).toBeGreaterThanOrEqual(1);
    for (const zoom of [1, 1.25, 1.7, 2.4, 3.1])
      for (const at of [
        [0, 0],
        [1, 1],
        [0.3, 0.8],
      ]) {
        const part = partOf(stage, zoom, at);
        const scene = { time: 5, only: 0, ...aimed(part, stage, 5) } as const;
        const shown = shownBy(project, scene);
        for (const key of ["x", "y", "width", "height"] as const)
          expect(shown[key]).toBeCloseTo(part[key], 2);
      }
  });

  it.each(EVERY)("shows as much as there is room for: %s", (_, project) => {
    const { usual, most } = stageAlone(project);
    const seen = usually(project);
    for (const key of ["x", "y", "width", "height"] as const)
      expect(usual[key]).toBeCloseTo(seen[key], 2);
    // More than all of it is room around it.
    expect(Math.min(1, most.width)).toBeCloseTo(seen.width, 2);
    expect(Math.min(1, most.height)).toBeCloseTo(seen.height, 2);
  });

  it("goes on filling a frame that it fills as usual", () => {
    const { usual, most, closest } = stageAlone(
      wide({ aspect: "9:16", cropX: 80, cropZoom: 150 }),
    );
    const width = (9 / 16) ** 2;
    expect(most.width).toBeCloseTo(width, 5);
    expect(most.height).toBe(1);
    expect(usual.width).toBeCloseTo(width / 1.5, 5);
    expect(usual.x).toBeCloseTo(0.8 * (1 - width / 1.5), 5);
    // Those 607 pixels hardly get any larger before they are blurred.
    expect(closest).toBeCloseTo(607.5 / 560, 5);
  });

  it("fills an upright frame before anything is cut off above and below", () => {
    const stage = stageAlone(wide({ frameMode: "fit", aspect: "9:16" }));
    expect(stage.usual).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(stage.most.width).toBe(1);
    expect(stage.most.height).toBeCloseTo((16 / 9) ** 2, 5);
    // That is closer than anywhere else, but it is still sharp.
    expect(stage.closest).toBeCloseTo((16 / 9) ** 2, 5);
    expect(
      stageAlone(wide({ frameMode: "fit", aspect: "1:1" })).closest,
    ).toBeCloseTo(2.4, 5);
  });

  it("is never closer than it is sharp", () => {
    const closest = (width: number, height: number, aspect: "9:16" | "16:9") =>
      stageAlone(film(width, height, { frameMode: "fit", aspect })).closest;
    expect(closest(1_120, 630, "9:16")).toBeCloseTo(2, 5);
    expect(closest(1_120, 630, "16:9")).toBeCloseTo(2, 5);
    expect(closest(480, 270, "9:16")).toBe(1);
    expect(closest(3_840, 2_160, "16:9")).toBeCloseTo(2.4, 5);
  });

  it("is only the screen where a camera has the other half", () => {
    const { most, pictures, focus } = stageAlone(
      recorded({ frameMode: "fill", cropX: 25, aspect: "16:9" }),
    );
    expect(pictures).toEqual({ cameraAt: CAMERA_AT });
    expect(focus.x).toBe(25);
    // 1600 × 900 pixels of a screen fill it.
    expect(most.width).toBeCloseTo(1, 2);
    expect(most.height).toBeCloseTo(1, 2);
  });
});

describe("captions in front of a screen", () => {
  const span = (project: Project) =>
    captionSpan(project)!.map((share) => share / 100);

  it("take their room only if there are some", () => {
    const project = wide({ frameMode: "fit", aspect: "9:16" });
    expect(stageAlone(project).words).toBeUndefined();
    const { words } = stageAlone(project, true);
    const [top, bottom] = span(project);
    expect(words!.y).toBeCloseTo(top, 5);
    expect(words!.y + words!.height).toBeCloseTo(bottom, 5);
    expect([words!.x, words!.width]).toEqual([0, 1]);
    expect(
      stageAlone({ ...project, captionStyle: "none" }, true).words,
    ).toBeUndefined();
  });

  it("are above or below a card, or in front of it", () => {
    const card = wide({ frameMode: "card", aspect: "9:16" });
    expect(stageAlone(card, true).words).toBeUndefined();
    const { words } = stageAlone(
      { ...card, cardPosition: 50, cardSize: 100, captionPosition: 50 },
      true,
    );
    expect(words!.y + words!.height / 2).toBeCloseTo(0.5, 2);
    expect(words!.height).toBeGreaterThan(0.1);
    expect([words!.x, words!.width]).toEqual([0, 1]);
  });

  it("are in front of one view of a split screen, or of both", () => {
    const talk = wide({ frameMode: "split", aspect: "9:16" });
    const words = (captionPosition: number, view: 0 | 1) =>
      stageOf({ ...talk, captionPosition }, view, true).words;
    expect(words(80, 0)).toBeUndefined();
    const below = words(80, 1)!;
    // In a view that begins in the middle of the frame.
    expect(below.y + below.height / 2).toBeCloseTo(0.6, 2);
    const [above, under] = [words(50, 0)!, words(50, 1)!];
    expect(above.y + above.height).toBeGreaterThan(1);
    expect(under.y).toBeLessThan(0);
    expect(stageOf({ ...talk, captionPosition: 80 }, 1).words).toBeUndefined();
  });
});
