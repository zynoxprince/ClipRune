import { describe, expect, it } from "vitest";
import {
  clearOfMarks,
  clipProgress,
  contrastInk,
  drawProgressBar,
  headlineAlpha,
  headlineSpan,
} from "../src/lib/overlay-render";
import { captionEntrance } from "../src/lib/caption-render";
import type { Project } from "../src/lib/types";

describe("text on colored backgrounds", () => {
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  it("always picks a readable ink", () => {
    for (const color of [
      "#d4f77d",
      "#ffffff",
      "#ffd166",
      "#7c3aed",
      "#ef4444",
      "#000000",
      "#777777",
      "#e879f9",
    ]) {
      const [a, b] = [luminance(color), luminance(contrastInk(color))].sort(
        (x, y) => y - x,
      );
      // 3:1 is the WCAG minimum for large bold text.
      expect((a + 0.05) / (b + 0.05), color).toBeGreaterThan(3);
    }
  });
});

describe("clip title timing", () => {
  const clip = { start: 10, end: 20 };
  it("is there from the very first frame and leaves on time", () => {
    expect(headlineAlpha({}, clip, 10)).toBe(1);
    expect(headlineAlpha({}, clip, 13)).toBe(1);
    expect(headlineAlpha({}, clip, 14)).toBe(0);
    expect(headlineAlpha({}, clip, 13.9)).toBeGreaterThan(0);
    expect(headlineAlpha({}, clip, 13.9)).toBeLessThan(1);
  });
  it("can stay for the whole clip but never shows outside it", () => {
    const always = { headlineSeconds: 0 };
    expect(headlineAlpha(always, clip, 20)).toBe(1);
    expect(headlineAlpha(always, clip, 9.9)).toBe(0);
    expect(headlineAlpha(always, clip, 20.1)).toBe(0);
  });
  it("counts seconds a viewer sees, not removed footage", () => {
    const cut = {
      ...clip,
      cuts: [{ start: 11, end: 16, kind: "manual" as const }],
    };
    expect(headlineAlpha({}, cut, 17)).toBe(1);
  });
});

describe("the place of a title", () => {
  it("has room for two lines, inside of the frame", () => {
    const usual = headlineSpan({ aspect: "1:1" });
    expect(usual[1] - usual[0]).toBeCloseTo(6 * 1.42 * 2);
    expect((usual[0] + usual[1]) / 2).toBeCloseTo(16);
    const bigger = { aspect: "16:9", headlineSize: 9 } as const;
    expect(headlineSpan({ ...bigger, headlinePosition: 5 })[0]).toBe(3);
    expect(headlineSpan({ ...bigger, headlinePosition: 90 })[1]).toBe(97);
  });
});

describe("a title near a name or a logo", () => {
  const name = { x: 30, y: 30, width: 150, height: 30 };
  // Two lines, 60 pixels high each.
  const place = (top: number, marks = [name], lines = [200, 340]) =>
    clearOfMarks(top, lines, 60, marks, 720, 720);

  it("stays where it is if it covers nothing", () => {
    expect(place(100)).toBe(100);
    expect(place(10, [])).toBe(10);
    // Short lines pass between what is in two corners.
    const opposite = { ...name, x: 540 };
    expect(place(20, [name, opposite], [150, 150])).toBe(20);
  });

  it("goes just past them, from the side it is on", () => {
    expect(place(40, [name], [340, 340])).toBe(30 + 30 + 9);
    const below = { ...name, y: 660 };
    const top = place(600, [below], [340, 340]);
    expect(top + 120).toBeLessThan(below.y);
    expect(top + 120).toBeGreaterThan(below.y - 20);
  });

  it("only moves as far as the lines that are in the way", () => {
    // The short first line fits beside the name, the long second one does not.
    expect(place(5, [name], [150, 340])).toBe(30 + 30 + 9 - 60);
  });

  it("passes a name below a logo as well", () => {
    const logo = { x: 30, y: 30, width: 100, height: 100 };
    const under = { ...name, y: 140 };
    expect(place(40, [logo, under], [340, 340])).toBe(140 + 30 + 9);
    expect(place(40, [under, logo], [340, 340])).toBe(140 + 30 + 9);
  });
});

describe("progress", () => {
  it("runs evenly across cuts from empty to full", () => {
    const clip = {
      start: 10,
      end: 20,
      cuts: [{ start: 12, end: 14, kind: "pause" as const }],
    };
    expect(clipProgress(clip, 10)).toBe(0);
    expect(clipProgress(clip, 12)).toBeCloseTo(0.25);
    expect(clipProgress(clip, 14)).toBeCloseTo(0.25);
    expect(clipProgress(clip, 20)).toBe(1);
    expect(clipProgress(clip, 99)).toBe(1);
    expect(clipProgress(clip, 0)).toBe(0);
  });

  /** The parts of a bar that is 9 pixels high: "rail 0–720, played 0–360". */
  const bar = (
    time: number,
    chapters?: number[],
    progressBar: Project["progressBar"] = "bottom",
    duration = 100,
  ) => {
    const drawn: string[] = [];
    const context = {
      fillStyle: "",
      fillRect(x: number, y: number, width: number, height: number) {
        expect([y, height]).toEqual([progressBar === "top" ? 0 : 1271, 9]);
        const name = this.fillStyle === "#ff0000" ? "played" : "rail";
        drawn.push(`${name} ${x}–${x + width}`);
      },
    };
    drawProgressBar(
      context as unknown as CanvasRenderingContext2D,
      {
        ...{ progressBar, accent: "#ff0000", duration },
        chapters: chapters?.map((time) => ({
          id: `${time}`,
          time,
          title: `At ${time}`,
        })),
      },
      { start: 0, end: duration },
      time,
      720,
      1280,
    );
    return drawn;
  };

  it("is one bar at the edge where somebody wants it", () => {
    expect(bar(50)).toEqual(["rail 0–720", "played 0–360"]);
    expect(bar(100, [], "top")).toEqual(["rail 0–720", "played 0–720"]);
    expect(bar(0)).toEqual(["rail 0–720"]);
    expect(bar(50, [], "none")).toEqual([]);
    expect(bar(50, [], undefined)).toEqual(["rail 0–720", "played 0–360"]);
  });

  it("has a gap in front of every chapter", () => {
    const chapters = [0, 25, 50];
    expect(bar(10, chapters)).toEqual([
      ...["rail 0–177", "played 0–72"],
      ...["rail 180–357", "rail 360–720"],
    ]);
    expect(bar(24.9, chapters)[1]).toBe("played 0–177");
    expect(bar(60, chapters)).toEqual([
      ...["rail 0–177", "played 0–177"],
      ...["rail 180–357", "played 180–357"],
      ...["rail 360–720", "played 360–432"],
    ]);
  });

  it("has no gaps where these would be all there is", () => {
    // 1.2 seconds are 9 pixels, and the last chapter has 7 of them.
    const chapters = [0, 50, 51.2, 53, 99];
    expect(bar(0, chapters)).toEqual([
      ...["rail 0–357", "rail 360–379", "rail 382–710", "rail 713–720"],
    ]);
    expect(bar(0, [0, 500, 995], "bottom", 1000)).toEqual([
      ...["rail 0–357", "rail 360–720"],
    ]);
    const many = Array.from({ length: 99 }, (_, index) => index);
    const parts = bar(100, many)
      .filter((part) => part.startsWith("played"))
      .map((part) => part.split(" ")[1].split("–").map(Number));
    for (const [from, to] of parts) expect(to - from).toBeGreaterThan(6);
  });
});

describe("caption entrances", () => {
  it("settle completely, so a resting caption is drawn normally", () => {
    for (const animation of ["pop", "fade", "rise"] as const) {
      expect(captionEntrance(animation, 0)!.alpha).toBe(0);
      expect(captionEntrance(animation, 0.3)).toBeNull();
    }
    expect(captionEntrance("none", 0)).toBeNull();
    expect(captionEntrance(undefined, 0)).toBeNull();
  });
});
