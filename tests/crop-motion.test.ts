import { describe, expect, it, vi } from "vitest";
import {
  cropFocusAtTime,
  cropKeyframesError,
  focusSteps,
  focusTime,
  MAX_CROP_KEYFRAMES,
  stillStretch,
  upsertCropKeyframe,
} from "../src/lib/crop-motion";
import { demoProject } from "../src/lib/demo";
import { projectForClip } from "../src/lib/appearance";
import { projectLimitError } from "../src/lib/project-limits";
import { projectSchema } from "../src/lib/project-schema";
import { parseProjectBackup } from "../src/lib/project-backup";
import { drawFrame } from "../src/lib/render";
import type { CropKeyframe, Project } from "../src/lib/types";

describe("source-relative crop focus", () => {
  const settings = {
    cropX: 40,
    cropY: 60,
    cropKeyframes: [
      { time: 10, x: 10, y: 90 },
      { time: 20, x: 90, y: 10 },
    ],
  };

  it.each([
    [0, 10, 90],
    [10, 10, 90],
    [12.5, 22.5, 77.5],
    [15, 50, 50],
    [17.5, 77.5, 22.5],
    [20, 90, 10],
    [72, 90, 10],
  ])("samples smooth focus at source time %s", (time, x, y) => {
    expect(cropFocusAtTime(settings, time)).toEqual({ x, y });
  });

  it("holds a single point and falls back to static focus for absent or empty tracks", () => {
    const single = { ...settings, cropKeyframes: [{ time: 15, x: 25, y: 75 }] };
    for (const time of [0, 15, 72])
      expect(cropFocusAtTime(single, time)).toEqual({ x: 25, y: 75 });
    expect(cropFocusAtTime({ cropX: 20 }, 10)).toEqual({ x: 20, y: 50 });
    expect(cropFocusAtTime({ ...settings, cropKeyframes: [] }, 15)).toEqual({
      x: 40,
      y: 60,
    });
  });

  it("never overshoots surrounding points and eases to zero speed at endpoints", () => {
    for (let time = 10; time <= 20; time += 0.125) {
      const focus = cropFocusAtTime(settings, time);
      expect(focus.x).toBeGreaterThanOrEqual(10);
      expect(focus.x).toBeLessThanOrEqual(90);
      expect(focus.y).toBeGreaterThanOrEqual(10);
      expect(focus.y).toBeLessThanOrEqual(90);
    }
    expect(cropFocusAtTime(settings, 10.001).x - 10).toBeLessThan(0.00001);
    expect(90 - cropFocusAtTime(settings, 19.999).x).toBeLessThan(0.00001);
  });

  it("samples each adjacent segment without merging other points", () => {
    const track = {
      cropX: 0,
      cropKeyframes: [
        { time: 0, x: 0, y: 100 },
        { time: 10, x: 100, y: 0 },
        { time: 12, x: 20, y: 80 },
      ],
    };
    expect(cropFocusAtTime(track, 10)).toEqual({ x: 100, y: 0 });
    expect(cropFocusAtTime(track, 11)).toEqual({ x: 60, y: 40 });
  });
});

describe("a crop that follows somebody", () => {
  const track = (...points: [time: number, x: number][]) => ({
    cropX: 0,
    cropKeyframes: points.map(([time, x]) => ({ time, x, y: 50 })),
  });

  it("goes past points on its way without stopping or overshooting", () => {
    const walk = track([0, 0], [2, 10], [3, 40], [5, 90], [8, 100], [10, 60]);
    const at = (time: number) => cropFocusAtTime(walk, time).x;
    for (const { time, x } of walk.cropKeyframes)
      expect(at(time)).toBeCloseTo(x, 9);
    let before = 0;
    for (let time = 0.05; time <= 8; time += 0.05) {
      expect(at(time)).toBeGreaterThanOrEqual(before - 1e-9);
      before = at(time);
    }
    const speed = (time: number) => (at(time + 0.01) - at(time - 0.01)) / 0.02;
    for (const time of [2, 3, 5]) {
      expect(speed(time)).toBeGreaterThan(3);
      // The same speed arrives and leaves.
      const change = at(time + 0.01) - 2 * at(time) + at(time - 0.01);
      expect(Math.abs(change)).toBeLessThan(0.02);
    }
    // It turns around at 8 and rests at both ends.
    for (const time of [0.01, 8, 9.99])
      expect(Math.abs(speed(time))).toBeLessThan(1);
  });

  /** Stands still, jumps with the picture that begins at 6 s, stands still. */
  const jump = track([2, 20], [5.9996, 20], [5.9998, 70], [9, 70]);

  it("stands still up to a jump and right after it", () => {
    const at = (time: number) => cropFocusAtTime(jump, time).x;
    for (const time of [2, 4, 5.9, 5.9996]) expect(at(time)).toBe(20);
    for (const time of [5.9998, 6, 7, 9]) expect(at(time)).toBe(70);
  });

  it("jumps with the picture and not with the clock", () => {
    const shown = (time: number, picture?: number) =>
      cropFocusAtTime(jump, focusTime(jump.cropKeyframes, time, picture)).x;
    expect(shown(6.01)).toBe(70);
    // The clock is ahead of the picture, or behind it.
    expect(shown(6.01, 5.967)).toBe(20);
    expect(shown(6.05, 5.967)).toBe(20);
    expect(shown(5.99, 6)).toBe(70);
    expect(shown(6.05, 6.033)).toBe(70);
    expect(shown(5.5, 5.49)).toBe(20);
  });

  it("does not wait for a picture that has been there for long", () => {
    // In a still picture that began at second 1, no cut can be seen.
    const at = (time: number) => focusTime(jump.cropKeyframes, time, 1);
    expect(at(7)).toBe(7);
    const slow = track([0, 0], [10, 100]);
    expect(focusTime(slow.cropKeyframes, 5, 1)).toBe(5);
    expect(focusTime(track().cropKeyframes, 5, 1)).toBe(5);
    expect(focusTime(undefined, 5, 1)).toBe(5);
  });

  it("holds the picture before the first of two quick jumps", () => {
    const twice = track(
      [0, 10],
      [5.9996, 10],
      [5.9998, 50],
      [6.0996, 50],
      [6.0998, 90],
    );
    const shown = (time: number, picture: number) =>
      cropFocusAtTime(twice, focusTime(twice.cropKeyframes, time, picture)).x;
    expect(shown(6.12, 5.967)).toBe(10);
    expect(shown(6.12, 6.067)).toBe(50);
    expect(shown(6.12, 6.1)).toBe(90);
  });

  it("is listed with a jump as one change", () => {
    const [start, before, after, end] = jump.cropKeyframes;
    expect(focusSteps(jump.cropKeyframes)).toEqual([
      { to: start },
      { from: before, to: after },
      { to: end },
    ]);
    expect(focusSteps([])).toEqual([]);
  });

  it("knows where it stands still", () => {
    const points = track([0, 5], [2, 20], [4, 20], [6, 20], [8, 70], [9, 70]);
    const around = (time: number) => stillStretch(points.cropKeyframes, time);
    expect(around(3)).toEqual([1, 3]);
    expect(around(5)).toEqual([1, 3]);
    expect(around(8.5)).toEqual([4, 5]);
    // On its way, at a point of its own, and outside of all points.
    for (const time of [1, 7, 4, 0, 9, 12, -1])
      expect(around(time)).toBeUndefined();
  });
});

describe("immutable focus point editing", () => {
  it("inserts in time order and replaces exact times without changing old snapshots", () => {
    const original = Object.freeze([
      Object.freeze({ time: 0, x: 10, y: 20 }),
      Object.freeze({ time: 20, x: 90, y: 80 }),
    ]);
    const point = { time: 10, x: 40, y: 60 };
    const inserted = upsertCropKeyframe(original, point, 72);
    expect(inserted.map((entry) => entry.time)).toEqual([0, 10, 20]);
    expect(inserted).not.toBe(original);
    expect(inserted[1]).not.toBe(point);
    point.x = 99;
    expect(inserted[1].x).toBe(40);
    const replaced = upsertCropKeyframe(
      inserted,
      { time: 10, x: 50, y: 55 },
      72,
    );
    expect(replaced).toHaveLength(3);
    expect(replaced[1]).toEqual({ time: 10, x: 50, y: 55 });
    expect(inserted[1]).toEqual({ time: 10, x: 40, y: 60 });
    expect(original).toHaveLength(2);
  });

  it("allows a replacement at the cap but rejects another point without truncating", () => {
    const points = Array.from({ length: MAX_CROP_KEYFRAMES }, (_, time) => ({
      time,
      x: 50,
      y: 50,
    }));
    const changed = upsertCropKeyframe(
      points,
      { time: 100, x: 0, y: 100 },
      MAX_CROP_KEYFRAMES,
    );
    expect(changed).toHaveLength(MAX_CROP_KEYFRAMES);
    expect(changed[100]).toEqual({ time: 100, x: 0, y: 100 });
    expect(points[100]).toEqual({ time: 100, x: 50, y: 50 });
    expect(() =>
      upsertCropKeyframe(
        points,
        { time: MAX_CROP_KEYFRAMES, x: 50, y: 50 },
        MAX_CROP_KEYFRAMES,
      ),
    ).toThrow("2000 focus points");
    expect(points).toHaveLength(MAX_CROP_KEYFRAMES);
  });

  it("rejects invalid existing tracks instead of silently sorting them", () => {
    const reversed = [
      { time: 20, x: 50, y: 50 },
      { time: 10, x: 50, y: 50 },
    ];
    expect(() =>
      upsertCropKeyframe(reversed, { time: 15, x: 50, y: 50 }, 72),
    ).toThrow("increasing order");
    expect(reversed.map((point) => point.time)).toEqual([20, 10]);
    expect(() =>
      upsertCropKeyframe(undefined, { time: 73, x: 50, y: 50 }, 72),
    ).toThrow("within the source");
    expect(() =>
      upsertCropKeyframe([], { time: 1, x: NaN, y: 50 }, 72),
    ).toThrow("between 0 and 100%");
    expect(
      upsertCropKeyframe(undefined, { time: 72, x: 0, y: 100 }, 72),
    ).toEqual([{ time: 72, x: 0, y: 100 }]);
  });
});

type Scope = "project" | "clip" | "history";
function projectWithTrack(scope: Scope, points: CropKeyframe[]): Project {
  const project = demoProject();
  if (scope === "project") return { ...project, cropKeyframes: points };
  const clip = { ...project.clips[0], appearance: { cropKeyframes: points } };
  if (scope === "clip") return { ...project, clips: [clip] };
  return {
    ...project,
    analyses: [
      {
        id: "analysis",
        createdAt: 1,
        model: "test/model",
        status: "complete",
        focus: "",
        minDuration: 1,
        maxDuration: 60,
        count: 1,
        clips: [clip],
      },
    ],
  };
}

describe.each<Scope>(["project", "clip", "history"])(
  "%s motion validation",
  (scope) => {
    it.each([
      ["negative time", [{ time: -1, x: 50, y: 50 }]],
      ["time after source duration", [{ time: 72.001, x: 50, y: 50 }]],
      ["nonfinite time", [{ time: Infinity, x: 50, y: 50 }]],
      ["nonfinite position", [{ time: 1, x: NaN, y: 50 }]],
      ["position outside crop range", [{ time: 1, x: 50, y: 101 }]],
      [
        "duplicate times",
        [
          { time: 1, x: 0, y: 0 },
          { time: 1, x: 100, y: 100 },
        ],
      ],
      [
        "reversed times",
        [
          { time: 2, x: 0, y: 0 },
          { time: 1, x: 100, y: 100 },
        ],
      ],
      [
        "too many points",
        Array.from({ length: MAX_CROP_KEYFRAMES + 1 }, (_, index) => ({
          time: index / 10,
          x: 50,
          y: 50,
        })),
      ],
    ] as [string, CropKeyframe[]][])(
      "rejects %s from edits and restored backups",
      async (_name, points) => {
        const project = projectWithTrack(scope, points);
        expect(cropKeyframesError(points, project.duration)).toBeDefined();
        expect(projectLimitError(project)).toBeDefined();
        expect(projectSchema.safeParse(project).success).toBe(false);
        await expect(
          parseProjectBackup(new Blob([JSON.stringify(project)])),
        ).rejects.toThrow("invalid ClipRune project data");
      },
    );

    it("accepts empty tracks and endpoints outside a clip but within the source", () => {
      for (const points of [
        [],
        [
          { time: 0, x: 0, y: 100 },
          { time: 72, x: 100, y: 0 },
        ],
      ]) {
        const project = projectWithTrack(scope, points);
        expect(projectLimitError(project)).toBeUndefined();
        expect(projectSchema.parse(project)).toEqual(project);
      }
    });
  },
);

function sourceRectangle(
  project: Project,
  time: number,
  sourceWidth: number,
  sourceHeight: number,
) {
  const context = { fillRect: vi.fn(), drawImage: vi.fn() };
  const source = {
    width: sourceWidth,
    height: sourceHeight,
  } as HTMLCanvasElement;
  drawFrame(
    context as unknown as CanvasRenderingContext2D,
    source,
    { ...project, captionStyle: "none" },
    time,
    100,
    100,
  );
  return context.drawImage.mock.calls[0].slice(1);
}

describe("rendered crop motion", () => {
  const project: Project = {
    ...demoProject(),
    cropKeyframes: [
      { time: 10, x: 0, y: 100 },
      { time: 14, x: 100, y: 0 },
    ],
  };

  it("moves horizontal and vertical source crop rectangles using the same easing", () => {
    expect(sourceRectangle(project, 11, 200, 100)).toEqual([
      15.625, 0, 100, 100, 0, 0, 100, 100,
    ]);
    expect(sourceRectangle(project, 11, 100, 200)).toEqual([
      0, 84.375, 100, 100, 0, 0, 100, 100,
    ]);
  });

  it("keeps the same source frame when the clip start is trimmed", () => {
    const clip = {
      ...project.clips[0],
      start: 0,
      end: 20,
      appearance: { cropKeyframes: project.cropKeyframes },
    };
    const beforeTrim = projectForClip(project, clip);
    const trimmed = { ...clip, start: 10 };
    const afterTrim = projectForClip(project, trimmed);
    expect(sourceRectangle(beforeTrim, 12, 200, 100)).toEqual([
      50, 0, 100, 100, 0, 0, 100, 100,
    ]);
    expect(sourceRectangle(afterTrim, 12, 200, 100)).toEqual(
      sourceRectangle(beforeTrim, 12, 200, 100),
    );
  });

  it("retains motion data in fit mode while keeping the complete source fixed", () => {
    const fit: Project = { ...project, frameMode: "fit" };
    for (const time of [0, 11, 14, 72])
      expect(sourceRectangle(fit, time, 200, 100)).toEqual([
        0, 0, 200, 100, 0, 25, 100, 50,
      ]);
    expect(fit.cropKeyframes).toBe(project.cropKeyframes);
  });
});
