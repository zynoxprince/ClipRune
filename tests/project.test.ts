import { describe, it, expect } from "vitest";
import { demoProject } from "../src/lib/demo";
import { projectSchema } from "../src/lib/storage";
import { outputSize } from "../src/lib/render";
import type { Project } from "../src/lib/types";
describe("project portability", () => {
  it("validates a JSON round trip", () => {
    const p = demoProject();
    expect(projectSchema.parse(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  it("rejects invalid styling, source times, and corrupted restores", () => {
    const p = demoProject();
    expect(
      projectSchema.safeParse({ ...p, accent: "url(https://example.com)" })
        .success,
    ).toBe(false);
    expect(
      projectSchema.safeParse({ ...p, clips: [{ ...p.clips[0], end: 1000 }] })
        .success,
    ).toBe(false);
    expect(projectSchema.safeParse({ ...p, duration: 0 }).success).toBe(false);
  });
  it("round-trips every styling option, clip title and post text", () => {
    const visual = {
      captionStyle: "typewriter",
      captionKeywords: true,
      captionEmoji: true,
      captionFont: "bangers",
      captionCase: "lower",
      captionAnimation: "rise",
      captionWordLimit: 3,
      captionOutline: 0,
      captionColor: "#ffeecc",
      cropZoom: 140,
      splitX: 10,
      splitY: 20,
      splitX2: 90,
      splitY2: 80,
      frameMode: "split",
      look: "golden",
      brightness: 110,
      contrast: 90,
      saturation: 0,
      vignette: 40,
      motion: "punch",
      progressBar: "bottom",
      headlineStyle: "accent",
      headlinePosition: 20,
      headlineSize: 7,
      headlineSeconds: 0,
      handle: "@studio",
      handlePosition: "bottom-right",
    } satisfies Partial<Project>;
    const demo = demoProject();
    const project: Project = {
      ...demo,
      ...visual,
      clips: demo.clips.map((clip) => ({
        ...clip,
        appearance: visual,
        headline: "Watch this",
        post: { title: "Title", caption: "Caption", hashtags: ["one", "two"] },
      })),
    };
    expect(projectSchema.parse(JSON.parse(JSON.stringify(project)))).toEqual(
      project,
    );
  });
  it("adds nothing to projects saved before these options existed", () => {
    const demo = demoProject();
    expect(JSON.stringify(projectSchema.parse(demo))).toBe(
      JSON.stringify(projectSchema.parse(JSON.parse(JSON.stringify(demo)))),
    );
    expect(Object.keys(projectSchema.parse(demo)).sort()).toEqual(
      Object.keys(demo).sort(),
    );
  });
  it.each([
    { captionFont: "comic-sans" },
    { captionWordLimit: 2.5 },
    { captionOutline: 201 },
    { captionColor: "red" },
    { cropZoom: 99 },
    { cropZoom: 301 },
    { look: "url(evil)" },
    { saturation: -1 },
    { vignette: 101 },
    { headlineSeconds: -1 },
    { handle: "x".repeat(41) },
    { handlePosition: "middle" },
  ])("rejects out-of-range styling: %j", (change) => {
    const project = demoProject();
    expect(projectSchema.safeParse({ ...project, ...change }).success).toBe(
      false,
    );
    expect(
      projectSchema.safeParse({
        ...project,
        clips: [{ ...project.clips[0], appearance: change }],
      }).success,
    ).toBe(false);
  });
  it("uses encoder-friendly even output dimensions", () => {
    const p = demoProject();
    for (const aspect of ["9:16", "1:1", "16:9", "4:5"] as const) {
      const size = outputSize({ ...p, aspect });
      expect(size.width % 2).toBe(0);
      expect(size.height % 2).toBe(0);
    }
  });
});
