import { describe, expect, it, vi } from "vitest";
import { demoProject } from "@/lib/demo";
import { drawFrame } from "@/lib/render";
import { projectSchema } from "@/lib/project-schema";
import type { Clip, Project } from "@/lib/types";

const video = { width: 1920, height: 1080 } as HTMLCanvasElement;
const clip: Clip = {
  id: "reel",
  title: "Reel",
  start: 0,
  end: 20,
  cuts: [{ start: 5, end: 15, kind: "manual" }],
};
const project = (changes: Partial<Project> = {}): Project => ({
  ...demoProject(),
  captionStyle: "clean",
  cropZoom: 100,
  cues: [{ id: "a", start: 0, end: 20, text: "Always readable" }],
  ...changes,
});

/** What is painted, in its order: pictures, covering colors and text. */
function paint(changes: Partial<Project>, time: number) {
  const steps: unknown[][] = [];
  const context = {
    globalAlpha: 1,
    fillStyle: "",
    direction: "ltr",
    font: "",
    canvas: { width: 720, height: 1280 },
    measureText: (text: string) => ({ width: text.length * 10 }),
    drawImage: (_: unknown, ...where: number[]) =>
      steps.push(["picture", ...where.slice(4)]),
    fillRect: (...where: number[]) =>
      steps.push([context.fillStyle, context.globalAlpha, ...where]),
    fillText: (text: string) => steps.push(["text", text]),
    strokeText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(() => (context.globalAlpha = 1)),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
  };
  drawFrame(
    context as unknown as CanvasRenderingContext2D,
    video,
    project(changes),
    time,
    720,
    1280,
    clip,
  );
  return steps;
}

describe("changes between moments in the picture", () => {
  it("leaves every other frame exactly as it was", () => {
    for (const time of [0, 2, 4.5, 15.5, 19.9])
      for (const transition of ["flash", "fade", "zoom", "slide"] as const)
        expect(paint({ transition }, time)).toEqual(paint({}, time));
    expect(paint({ transition: "none" }, 4.99)).toEqual(paint({}, 4.99));
  });

  it("covers the picture, and never the text", () => {
    const steps = paint({ transition: "fade" }, 4.95);
    const kinds = steps.map(([kind]) => kind);
    const veil = steps.findIndex(
      ([color, alpha]) => color === "#000000" && Number(alpha) > 0.5,
    );
    expect(veil).toBeGreaterThan(kinds.indexOf("picture"));
    expect(veil).toBeLessThan(kinds.indexOf("text"));
    expect(steps[veil].slice(2)).toEqual([0, 0, 720, 1280]);
  });

  it("moves the picture out on one side and in from the other", () => {
    const x = (time: number) =>
      paint({ transition: "slide" }, time).find(
        ([kind]) => kind === "picture",
      )![1];
    expect(x(4.7)).toBe(0);
    expect(x(4.95)).toBeLessThan(-100);
    expect(x(15.02)).toBeGreaterThan(100);
    expect(x(15.5)).toBe(0);
  });

  it("is a setting that backups keep", () => {
    const { data } = projectSchema.safeParse(project({ transition: "zoom" }));
    expect(data?.transition).toBe("zoom");
    expect(
      projectSchema.safeParse({ ...project(), transition: "spin" }).success,
    ).toBe(false);
    expect("transition" in projectSchema.parse(project())).toBe(false);
  });
});
