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
  it("keeps which files it was made of, if they follow each other", () => {
    const project = demoProject();
    const made = (...starts: number[]) => ({
      ...project,
      parts: starts.map((start) => ({ name: `At ${start}.mp4`, start })),
    });
    const good = made(0, 4.034, 9);
    expect(projectSchema.parse(good)).toEqual(good);
    for (const starts of [
      // One file alone has no parts, and no part has nothing in it.
      [0],
      [1, 4],
      [0, 9, 4],
      [0, 4, 4],
      [0, project.duration],
      Array.from({ length: 101 }, (_, index) => index / 10),
    ])
      expect(projectSchema.safeParse(made(...starts)).success).toBe(false);
    const parts = good.parts.with(1, { name: "x".repeat(301), start: 4 });
    expect(projectSchema.safeParse({ ...project, parts }).success).toBe(false);
    // Also in which of them nobody talks, but nothing that is no answer.
    const silent = { ...good.parts[1], speechless: true };
    const known = { ...good, parts: good.parts.with(1, silent) };
    expect(projectSchema.parse(known)).toEqual(known);
    const odd = { ...silent, speechless: false };
    expect(
      projectSchema.safeParse({ ...good, parts: good.parts.with(1, odd) })
        .success,
    ).toBe(false);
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
      behindPeople: "picture",
      behindStrength: 35.5,
      behindColor: "#00b140",
      behindPicture: "data:image/jpeg;base64,/9j/",
      behindAlways: true,
      motion: "punch",
      progressBar: "bottom",
      headlineStyle: "accent",
      headlinePosition: 20,
      headlineSize: 7,
      headlineSeconds: 0,
      handle: "@studio",
      handlePosition: "bottom-right",
      logo: "data:image/webp;base64,UklGRg==",
      logoPosition: "bottom-left",
      logoSize: 22.5,
      logoOpacity: 60,
      volume: 150,
      evenLoudness: true,
      mono: true,
      noise: "reduce",
      fadeIn: 0.25,
      fadeOut: 2,
      music: { id: "song", name: "Song" },
      musicVolume: 30,
      musicDucking: 100,
      musicStart: 12,
    } satisfies Partial<Project>;
    const demo = demoProject();
    const project: Project = {
      ...demo,
      ...visual,
      clips: demo.clips.map((clip) => ({
        ...clip,
        // A clip can do without the music that all others have.
        appearance: { ...visual, music: null },
        headline: "Watch this",
        post: { title: "Title", caption: "Caption", hashtags: ["one", "two"] },
      })),
      broll: [
        { id: "drawn", start: 1, end: 3, prompt: "A lighthouse at night" },
        {
          id: "own",
          start: 4,
          end: 6.5,
          prompt: "slide",
          own: true,
          fit: "half",
          x: 12.5,
          y: 100,
        },
      ],
    };
    expect(projectSchema.parse(JSON.parse(JSON.stringify(project)))).toEqual(
      project,
    );
  });
  it("rejects sound settings that nothing can play", () => {
    const demo = demoProject();
    const accepts = (changes: object) =>
      projectSchema.safeParse({ ...demo, ...changes }).success;
    expect(accepts({ volume: 200, music: null })).toBe(true);
    for (const changes of [
      { volume: 201 },
      { volume: -1 },
      { fadeIn: NaN },
      { fadeOut: 11 },
      { music: { id: "", name: "Song" } },
      { music: { id: "song" } },
      { musicVolume: 101 },
      { musicStart: -1 },
    ])
      expect(accepts(changes)).toBe(false);
  });
  it("rejects cutaways that nothing can show", () => {
    const demo = demoProject();
    const picture = { id: "a", start: 1, end: 3, prompt: "slide" };
    const accepts = (changes: object) =>
      projectSchema.safeParse({ ...demo, broll: [{ ...picture, ...changes }] })
        .success;
    expect(accepts({})).toBe(true);
    for (const changes of [
      { fit: "stretch" },
      { x: 101 },
      { y: -1 },
      { own: "yes" },
      { end: 0.5 },
    ])
      expect(accepts(changes)).toBe(false);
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
    { behindPeople: "beach" },
    { behindStrength: 101 },
    { behindColor: "green" },
    { behindPicture: "https://example.com/beach.jpg" },
    { behindPicture: "data:image/svg+xml;base64,PHN2Zz4=" },
    { behindAlways: "yes" },
    { headlineSeconds: -1 },
    { handle: "x".repeat(41) },
    { handlePosition: "middle" },
    { logoPosition: "middle" },
    { logoSize: 51 },
    { logo: "https://example.com/logo.png" },
    { logo: "data:text/html;base64,PGI+" },
    { logo: "data:image/svg+xml;base64,PHN2Zz4=" },
    { logo: `data:image/png;base64,${"A".repeat(400_000)}` },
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
