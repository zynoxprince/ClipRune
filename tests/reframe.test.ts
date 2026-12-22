import { describe, expect, it } from "vitest";
import { frameRect, splitPanels } from "../src/lib/framing";
import {
  canReframe,
  movePicture,
  panelAt,
  placeText,
  SAFE_ZONE,
  zoomPicture,
} from "../src/lib/reframe";
import { cropFocusAtTime } from "../src/lib/crop-motion";
import { createProject, type Project } from "../src/lib/types";

const wide = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  ...changes,
});
/** Where a source pixel appears in the frame, as a share of its width. */
const seenAt = (project: Project, sourceX: number, time = 0) => {
  const focus = cropFocusAtTime(project, time);
  const rect = frameRect(
    1920,
    1080,
    562.5,
    1000,
    "fill",
    focus.x,
    focus.y,
    (project.cropZoom ?? 100) / 100,
  );
  return (sourceX - rect.sx) / rect.sw;
};

describe("dragging the picture", () => {
  it("keeps what was grabbed under the pointer", () => {
    for (const cropZoom of [100, 180]) {
      const project = wide({ cropX: 50, cropY: 50, cropZoom });
      const before = seenAt(project, 960);
      const changes = movePicture(project, { time: 0 }, { x: 0.2, y: 0 });
      expect(seenAt({ ...project, ...changes }, 960) - before).toBeCloseTo(
        0.2,
        2,
      );
    }
  });
  it("stops at the edges of the video and leaves a locked direction alone", () => {
    const project = wide({ cropX: 40, cropY: 30 });
    expect(movePicture(project, { time: 0 }, { x: 5, y: 5 })).toEqual({
      cropX: 0,
      cropY: 30,
    });
    expect(movePicture(project, { time: 0 }, { x: -5, y: 0 }).cropX).toBe(100);
  });
  it("moves with the pointer while the picture pushes in", () => {
    const clip = { id: "c", title: "", start: 0, end: 10 };
    const project = wide({ motion: "push" });
    const start = movePicture(project, { time: 0, clip }, { x: 0.1, y: 0 });
    const end = movePicture(project, { time: 10, clip }, { x: 0.1, y: 0 });
    // Closer in, the same distance on screen is less of the source.
    expect(50 - end.cropX!).toBeLessThan(50 - start.cropX!);
  });
  it("edits the focus point at the playhead when the crop already moves", () => {
    const cropKeyframes = [
      { time: 0, x: 20, y: 50 },
      { time: 10, x: 80, y: 50 },
    ];
    const project = wide({ cropKeyframes });
    const { cropKeyframes: next, ...rest } = movePicture(
      project,
      { time: 5 },
      { x: 0, y: 0 },
    );
    expect(rest).toEqual({});
    expect(next).toEqual([
      cropKeyframes[0],
      { time: 5, x: 50, y: 50 },
      cropKeyframes[1],
    ]);
    expect(project.cropKeyframes).toBe(cropKeyframes);
  });
  it("moves all of a stretch where the crop stands still", () => {
    const cropKeyframes = [
      { time: 0, x: 20, y: 50 },
      { time: 4, x: 20, y: 50 },
      { time: 4.0002, x: 80, y: 50 },
      { time: 9, x: 80, y: 50 },
    ];
    const project = wide({ cropKeyframes });
    const { cropKeyframes: next } = movePicture(
      project,
      { time: 6 },
      { x: 0.1, y: 0 },
    );
    expect(next?.slice(0, 2)).toEqual(cropKeyframes.slice(0, 2));
    expect(next?.map(({ time }) => time)).toEqual([0, 4, 4.0002, 9]);
    expect(next?.[2].x).toBeLessThan(80);
    expect(next?.[3].x).toBe(next?.[2].x);
    // A point under the playhead is meant on its own.
    const { cropKeyframes: single } = movePicture(
      project,
      { time: 9 },
      { x: 0.1, y: 0 },
    );
    expect(single?.slice(0, 3)).toEqual(cropKeyframes.slice(0, 3));
    expect(single?.[3].x).toBeLessThan(80);
  });
  it("aims each half of a split screen on its own", () => {
    const project = wide({ frameMode: "split" });
    expect(panelAt(project, { x: 0.5, y: 0.2 })).toBe(0);
    expect(panelAt(project, { x: 0.5, y: 0.8 })).toBe(1);
    const landscape = wide({ frameMode: "split", aspect: "16:9" });
    expect(panelAt(landscape, { x: 0.2, y: 0.8 })).toBe(0);
    expect(panelAt(landscape, { x: 0.8, y: 0.2 })).toBe(1);

    const top = movePicture(project, { time: 0, panel: 0 }, { x: 0.1, y: 0 });
    const bottom = movePicture(
      project,
      { time: 0, panel: 1 },
      { x: 0.1, y: 0 },
    );
    expect(Object.keys(top)).toEqual(["splitX", "splitY"]);
    expect(Object.keys(bottom)).toEqual(["splitX2", "splitY2"]);
    const [panel] = splitPanels(562.5, 1000);
    const rect = frameRect(1920, 1080, panel.width, panel.height, "fill", 20);
    expect(top.splitX).toBeCloseTo(
      20 - ((0.1 * rect.sw) / (1920 - rect.sw)) * 100,
      0,
    );
  });
  it("knows when there is nothing to move", () => {
    expect(canReframe(wide(), { time: 0 })).toBe(true);
    expect(canReframe(wide({ aspect: "16:9" }), { time: 0 })).toBe(false);
    expect(
      canReframe(wide({ aspect: "16:9", cropZoom: 120 }), { time: 0 }),
    ).toBe(true);
    expect(canReframe(wide({ frameMode: "fit" }), { time: 0 })).toBe(false);
    expect(canReframe(wide({ demo: true }), { time: 0 })).toBe(false);
  });
  it("zooms within its limits", () => {
    expect(zoomPicture(wide(), 1.5)).toEqual({ cropZoom: 150 });
    expect(zoomPicture(wide(), 0.2)).toEqual({ cropZoom: 100 });
    expect(zoomPicture(wide({ cropZoom: 280 }), 2)).toEqual({ cropZoom: 300 });
  });
});

describe("dragging text", () => {
  const caption = { vertical: true, min: 10, max: 90 };
  it("snaps to the middle and to the edges of the safe area", () => {
    expect(placeText(50.9, 8, caption)).toEqual({ position: 50, guide: 50 });
    expect(placeText(75.2, 10, caption)).toEqual({
      position: 75,
      guide: 100 - SAFE_ZONE.bottom,
    });
    expect(placeText(17, 10, caption)).toEqual({
      position: 17,
      guide: SAFE_ZONE.top,
    });
  });
  it("moves freely elsewhere and stays within its limits", () => {
    expect(placeText(63.27, 8, caption)).toEqual({ position: 63.3 });
    expect(placeText(-20, 8, caption)).toEqual({ position: 10 });
    expect(placeText(130, 8, caption)).toEqual({ position: 90 });
  });
  it("ignores app buttons in other shapes", () => {
    expect(placeText(75.2, 10, { ...caption, vertical: false })).toEqual({
      position: 75.2,
    });
  });
});
