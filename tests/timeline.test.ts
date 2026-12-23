import { describe, expect, it } from "vitest";
import {
  clampView,
  clipEdge,
  clipView,
  followView,
  isWholeView,
  moveRange,
  rangesPath,
  revealClip,
  rulerTicks,
  snapTargets,
  snapStart,
  snapTime,
  waveformPath,
  zoomView,
} from "../src/lib/timeline";
import { demoProject } from "../src/lib/demo";

describe("timeline view", () => {
  it("zooms around the pointer and never leaves the video", () => {
    const whole = { start: 0, end: 600 };
    const closer = zoomView(whole, 4, 450, 600);
    expect(closer.end - closer.start).toBe(150);
    // 450 s sat at three quarters of the width and still does.
    expect((450 - closer.start) / 150).toBeCloseTo(0.75);
    expect(zoomView(closer, 0.0001, 10, 600)).toEqual(whole);
    const closest = zoomView(whole, 1e6, 600, 600);
    expect(closest).toEqual({ start: 596, end: 600 });
    expect(isWholeView(whole, 600)).toBe(true);
    expect(isWholeView(closer, 600)).toBe(false);
  });
  it("shows short videos whole at every zoom", () => {
    expect(zoomView({ start: 0, end: 3 }, 10, 1, 3)).toEqual({
      start: 0,
      end: 3,
    });
    expect(clampView({ start: -5, end: 50 }, 3)).toEqual({ start: 0, end: 3 });
  });
  it("frames a clip with room to extend both edges", () => {
    expect(clipView({ start: 100, end: 130 }, 600)).toEqual({
      start: 94,
      end: 136,
    });
    expect(clipView({ start: 0, end: 30 }, 600).start).toBe(0);
  });
  it("turns the page only when the playhead leaves", () => {
    const view = { start: 100, end: 120 };
    expect(followView(view, 110, 600)).toBe(view);
    expect(followView(view, 121, 600)).toEqual({ start: 119, end: 139 });
    expect(followView(view, 599, 600)).toEqual({ start: 580, end: 600 });
    expect(followView(view, 0, 600)).toEqual({ start: 0, end: 20 });
  });
});

describe("timeline ruler", () => {
  it("labels round times without crowding", () => {
    for (const [start, end, width] of [
      [0, 6, 400],
      [0, 86_400, 440],
      [93.4, 97.4, 440],
      [0, 600, 900],
    ]) {
      const { step, times } = rulerTicks({ start, end }, width);
      expect(times.length).toBeGreaterThan(1);
      expect((step * width) / (end - start)).toBeGreaterThanOrEqual(64);
      for (const time of times) {
        expect(time).toBeGreaterThanOrEqual(start - 1e-6);
        expect(time).toBeLessThanOrEqual(end);
        expect((time / step) % 1).toBeCloseTo(0);
      }
    }
    expect(rulerTicks({ start: 0, end: 10 }, 0).times).toEqual([]);
  });
});

describe("dragging clip edges", () => {
  it("snaps to the nearest caption, clip or playhead within reach", () => {
    const project = demoProject();
    const [first, second] = project.clips;
    const targets = snapTargets(project, first.id, 12.34);
    expect(targets).toContain(12.34);
    expect(targets).toContain(second.start);
    expect(targets).toContain(project.cues[0].end);
    const parts = [0, 17.123].map((start) => ({ name: "a.mp4", start }));
    expect(targets).not.toContain(17.123);
    expect(snapTargets({ ...project, parts }, first.id, 0)).toContain(17.123);
    expect(snapTime(12.3, [12.34], 0.05)).toBe(12.34);
    expect(snapTime(12.2, [12.34], 0.05)).toBe(12.2);
    expect(snapTime(5, [4.9, 5.05], 0.2)).toBe(5.05);
    // Something that is moved as a whole can snap at either end.
    expect(snapStart(5, 3, [4.9], 0.2)).toBe(4.9);
    expect(snapStart(5, 3, [8.1], 0.2)).toBeCloseTo(5.1);
    expect(snapStart(5, 3, [4.9, 8.1], 0.2)).toBe(4.9);
    expect(snapStart(5, 3, [6], 0.2)).toBe(5);
  });
  it("keeps the clip valid, even at the very end of the source", () => {
    const clip = { start: 10, end: 20 };
    expect(clipEdge(clip, "start", 30, 60)).toBe(19.8);
    expect(clipEdge(clip, "start", -4, 60)).toBe(0);
    expect(clipEdge(clip, "end", 3, 60)).toBe(10.2);
    expect(clipEdge(clip, "end", 99, 60.00049)).toBeLessThanOrEqual(60.00049);
    expect(clipEdge(clip, "end", 99, 60.0006)).toBe(60.0006);
    expect(clipEdge({ start: 0, end: 0.1 }, "start", 5, 60)).toBe(0);
  });
});

describe("revealClip", () => {
  const whole = { start: 0, end: 3600 };
  it("zooms in on a clip that would be a sliver", () => {
    const view = revealClip(whole, { start: 1000, end: 1030 }, 3600);
    expect(view).toEqual({ start: 994, end: 1036 });
  });
  it("leaves a comfortable view alone", () => {
    const view = { start: 0, end: 60 };
    expect(revealClip(view, { start: 5, end: 30 }, 60)).toBe(view);
  });
  it("moves when part of the clip is out of sight", () => {
    const view = revealClip({ start: 0, end: 20 }, { start: 10, end: 30 }, 60);
    expect(view).toEqual({ start: 6, end: 34 });
  });
});

describe("moveRange", () => {
  it("keeps the length and stays inside the video", () => {
    const clip = { start: 10, end: 25 };
    expect(moveRange(clip, 12.34567, 60)).toEqual({
      start: 12.346,
      end: 27.346,
    });
    expect(moveRange(clip, -5, 60)).toEqual({ start: 0, end: 15 });
    expect(moveRange(clip, 58, 60)).toEqual({ start: 45, end: 60 });
  });
});

describe("timeline shapes", () => {
  it("draws the level in seconds around the centre line", () => {
    expect(waveformPath({ peaks: [1, 0], duration: 4 }, 20, 10)).toBe(
      "M1 10L3 19.5L3 20.5L1 30Z",
    );
  });
  it("draws ranges as boxes in seconds", () => {
    expect(rangesPath([{ start: 1.23456, end: 2 }], 40, 8)).toBe(
      "M1.235 40H2V48H1.235Z",
    );
  });
});

it("snaps to words, captions and other clips but not to the clip itself", () => {
  const targets = snapTargets(
    {
      duration: 60,
      cues: [{ id: "c", start: 1, end: 2, text: "Hi" }],
      words: [{ text: "Hi", start: 1.1, end: 1.4 }],
      clips: [
        { id: "a", title: "A", start: 5, end: 9 },
        { id: "b", title: "B", start: 20, end: 30 },
      ],
    },
    "a",
    12,
  );
  expect(targets.sort((x, y) => x - y)).toEqual([
    0, 1, 1.1, 1.4, 2, 12, 20, 30, 60,
  ]);
});
