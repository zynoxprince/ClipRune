import { describe, expect, it } from "vitest";
import { captionSpan } from "@/lib/caption-render";
import { demoProject } from "@/lib/demo";
import { coveredArea } from "@/lib/picture-area";
import { STYLE_TEMPLATES } from "@/lib/style-templates";
import {
  ASPECTS,
  createProject,
  type Aspect,
  type Project,
  type WaveStyle,
} from "@/lib/types";
import {
  drawWave,
  hearAround,
  waveArea,
  wavePosition,
} from "@/lib/wave-render";
import { lacksLevels, waveColor, waveStyle } from "@/lib/wave-settings";

const SHAPES = Object.keys(ASPECTS) as Aspect[];
/** Loud at first, and quiet after ten seconds. */
const levels = "8".repeat(200) + "e".repeat(200);
const waveform = { peaks: [1], duration: 20, levels };
const podcast = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Night shift", 20, "show.mp3", 1080, 1080),
  audioOnly: true,
  frameMode: "card",
  waveform,
  ...changes,
});

describe("whether there is a wave", () => {
  it("is where nothing else moves, unless somebody decides otherwise", () => {
    expect(waveStyle({})).toBe("none");
    expect(waveStyle({ audioOnly: true })).toBe("bars");
    expect(waveStyle({ waveStyle: "auto", audioOnly: true })).toBe("bars");
    expect(waveStyle({ waveStyle: "none", audioOnly: true })).toBe("none");
    expect(waveStyle({ waveStyle: "memo" })).toBe("memo");
  });

  it("has to hear the sound first, but not for the sample", () => {
    expect(lacksLevels(podcast())).toBe(false);
    expect(lacksLevels(podcast({ waveform: undefined }))).toBe(true);
    // Heard before there were waves.
    const old = { peaks: [1], duration: 20 };
    expect(lacksLevels(podcast({ waveform: old }))).toBe(true);
    expect(lacksLevels(podcast({ waveform: old, waveStyle: "none" }))).toBe(
      false,
    );
    expect(lacksLevels({ demo: true, waveStyle: "bars" })).toBe(false);
  });

  it("has the accent color, whichever that is, or its own", () => {
    expect(waveColor({ accent: "#ff0000" })).toBe("#ff0000");
    expect(waveColor({ accent: "#ff0000", waveColor: "accent" })).toBe(
      "#ff0000",
    );
    expect(waveColor({ accent: "#ff0000", waveColor: "#00ff00" })).toBe(
      "#00ff00",
    );
  });
});

describe("where a wave goes", () => {
  const waveOf = (project: Project) => {
    const { y, height } = waveArea(
      project,
      ASPECTS[project.aspect] * 1000,
      1000,
    );
    return [y / 10, (y + height) / 10];
  };
  const apart = (a: number[], b: number[]) => a[1] <= b[0] || b[1] <= a[0];

  it("is between a card and its captions in a new podcast", () => {
    const project = podcast();
    const wave = waveOf(project);
    const card = coveredArea(project, 562.5, 1000);
    expect(wave[0]).toBeGreaterThan((card.y + card.height) / 10);
    expect(wave[1]).toBeLessThan(captionSpan(project)![0]);
  });

  it("stays clear of captions wherever a template puts them", () => {
    for (const { id, style } of STYLE_TEMPLATES)
      for (const frameMode of ["card", "fit", "fill"] as const) {
        const project = podcast({ ...style, frameMode });
        expect(apart(waveOf(project), captionSpan(project)!), id).toBe(true);
      }
  });

  it("goes below a picture that is fitted in, where that is free", () => {
    for (const captionStyle of ["clean", "none"] as const) {
      const project = podcast({ frameMode: "fit", captionStyle });
      const picture = coveredArea(project, 562.5, 1000);
      expect(waveOf(project)[0]).toBeGreaterThan(
        (picture.y + picture.height) / 10,
      );
    }
  });

  it("is where somebody puts it, and always inside of the frame", () => {
    expect(wavePosition(podcast({ wavePosition: 30 }))).toBe(30);
    const usual = wavePosition(podcast());
    expect(wavePosition(podcast({ wavePosition: "auto" }))).toBe(usual);
    for (const aspect of SHAPES)
      for (const waveSize of [undefined, 6, 30])
        for (const at of [undefined, 0, 50, 100]) {
          const project = podcast({ aspect, waveSize, wavePosition: at });
          const width = ASPECTS[aspect] * 1000;
          const area = waveArea(project, width, 1000);
          expect(area.x).toBeGreaterThanOrEqual(0);
          expect(area.x + area.width).toBeLessThanOrEqual(width);
          expect(area.y).toBeGreaterThan(0);
          expect(area.y + area.height).toBeLessThan(1000);
        }
  });
});

describe("what a wave hears", () => {
  /** As loud as the second it belongs to. */
  const steps = Float32Array.from({ length: 400 }, (_, index) =>
    Math.floor(index / 20),
  );
  const clip = {
    start: 2,
    end: 10,
    cuts: [{ start: 4, end: 7, kind: "manual" as const }],
  };

  it("is what comes before and after in the finished clip", () => {
    const hear = hearAround(steps, clip, 3.5);
    expect(hear(0)).toBeCloseTo(3);
    expect(hear(-1)).toBeCloseTo(2);
    // The three seconds in between are cut out.
    expect(hear(1)).toBeCloseTo(7);
    expect(hear(3)).toBeCloseTo(9);
  });

  it("follows a faster clip", () => {
    const hear = hearAround(steps, { ...clip, speed: 2 }, 3.5);
    expect(hear(0)).toBeCloseTo(3);
    // One second later there are two more seconds of the recording.
    expect(hear(1)).toBeCloseTo(8);
    expect(hear(1.8)).toBeUndefined();
    // Another speed right after that is not answered with the old one.
    expect(hearAround(steps, clip, 3.5)(1)).toBeCloseTo(7);
  });

  it("is nothing after the end, and a mirror before the start", () => {
    expect(hearAround(steps, clip, 9.5)(1)).toBeUndefined();
    const first = hearAround(steps, clip, 2);
    expect(first(-1.5)).toBe(first(1.5));
    // Outside of every clip there is only the recording itself.
    expect(hearAround(steps, clip, 14.5)(1)).toBeCloseTo(15);
  });
});

describe("drawing a wave", () => {
  type Shape = { height: number; color: unknown; alpha: number };
  /** Paints on a canvas that writes down every shape of the wave. */
  function paint(project: Project, time: number) {
    const shapes: Shape[] = [];
    let path: number[] = [];
    let highest = Infinity;
    let lowest = -Infinity;
    const reach = (y: number) => {
      highest = Math.min(highest, y);
      lowest = Math.max(lowest, y);
    };
    const context = {
      globalAlpha: 1,
      fillStyle: "" as unknown,
      save() {},
      restore() {},
      beginPath() {
        path = [];
        highest = Infinity;
        lowest = -Infinity;
      },
      roundRect: (_x: number, _y: number, _width: number, height: number) =>
        void path.push(height),
      rect: (_x: number, _y: number, _width: number, height: number) =>
        void path.push(height),
      moveTo: (_x: number, y: number) => reach(y),
      quadraticCurveTo: (_cx: number, cy: number, _x: number, y: number) => {
        reach(cy);
        reach(y);
      },
      closePath: () => void path.push(lowest - highest),
      fill() {
        for (const height of path)
          shapes.push({
            height,
            color: this.fillStyle,
            alpha: this.globalAlpha,
          });
      },
    };
    const range = { start: 0, end: 20 };
    const area = drawWave(
      context as unknown as CanvasRenderingContext2D,
      project,
      range,
      time,
      1080,
      1920,
    );
    return { area, shapes, tallest: Math.max(...shapes.map((s) => s.height)) };
  }
  const WAVES: WaveStyle[] = ["bars", "memo", "ribbon"];

  it("moves with the voice in every style", () => {
    for (const style of WAVES) {
      const loud = paint(podcast({ waveStyle: style }), 6);
      const quiet = paint(podcast({ waveStyle: style }), 15);
      const size = loud.area!.height;
      // A voice memo has a line for now, as high as the wave itself.
      const line = style === "memo" ? loud.shapes.pop() : undefined;
      if (line) quiet.shapes.pop();
      const tallest = (shapes: Shape[]) =>
        Math.max(...shapes.map(({ height }) => height));
      expect(tallest(loud.shapes), style).toBeGreaterThan(size * 0.45);
      expect(tallest(loud.shapes), style).toBeLessThanOrEqual(size);
      expect(tallest(quiet.shapes), style).toBeLessThan(
        tallest(loud.shapes) * 0.4,
      );
    }
    const lit = (time: number) =>
      paint(podcast({ waveStyle: "blocks" }), time).shapes.filter(
        ({ alpha }) => alpha === 1,
      ).length;
    expect(lit(6)).toBeGreaterThan(lit(15) * 2);
  });

  it("is a flat line while nobody has listened yet", () => {
    const { area, tallest } = paint(podcast({ waveform: undefined }), 6);
    expect(tallest).toBeLessThan(area!.height * 0.15);
    expect(area).toEqual(waveArea(podcast(), 1080, 1920));
  });

  it("paints nothing at all without a style", () => {
    const { area, shapes } = paint(podcast({ waveStyle: "none" }), 6);
    expect(area).toBeUndefined();
    expect(shapes).toEqual([]);
  });

  it("has its color, and moves with the captions of the sample", () => {
    const { shapes } = paint(podcast({ waveColor: "#ff00aa" }), 6);
    expect(new Set(shapes.map(({ color }) => color))).toEqual(
      new Set(["#ff00aa"]),
    );
    const sample = { ...demoProject(), waveStyle: "bars" } as Project;
    const [cue] = sample.cues;
    const during = paint(sample, (cue.start + cue.end) / 2);
    expect(during.tallest).toBeGreaterThan(during.area!.height * 0.3);
  });
});
