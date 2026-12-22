import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "@/lib/appearance";
import { demoProject } from "@/lib/demo";
import {
  matchingTemplate,
  presetFromSettings,
  settingsFromPreset,
  STYLE_TEMPLATES,
} from "@/lib/style-templates";
import {
  applyStyle,
  changeShape,
  sizesIn,
  textsIn,
  UPRIGHT,
} from "@/lib/text-sizes";
import type { Aspect, Project, VisualSettings } from "@/lib/types";

const project: Project = { ...demoProject(), aspect: "9:16", fontSize: 6 };
const [first, second] = project.clips;
const own = (changes: Partial<VisualSettings>, from = project) =>
  applyAppearance(from, changes, second.id);
/** Shape and text sizes of the project, then of every clip in it. */
const sizes = (from: Project) =>
  [undefined, ...from.clips].map((clip) => {
    const { aspect, fontSize, headlineSize = 6 } = projectForClip(from, clip);
    return [aspect, fontSize, headlineSize];
  });

describe("text sizes in other shapes", () => {
  it("change only between wide videos and all others", () => {
    const texts = { fontSize: 6, headlineSize: 5 };
    expect(sizesIn("1:1", texts, "9:16")).toEqual({});
    expect(sizesIn("16:9", texts, "4:5")).toEqual({
      fontSize: 3.6,
      headlineSize: 3,
    });
    expect(sizesIn("4:5", { fontSize: 3.6 }, "16:9")).toEqual({ fontSize: 6 });
    // What a style does not have, it does not change.
    expect(sizesIn("16:9", {}, "9:16")).toEqual({});
    // A title without a size has the usual one, which changes as well.
    expect(textsIn("16:9", project)).toEqual({
      fontSize: 3.6,
      headlineSize: 3.6,
    });
  });

  it("stay the same to the eye when every clip changes its shape", () => {
    const wide = changeShape(own({ fontSize: 9 }), "16:9");
    expect(sizes(wide)).toEqual([
      ["16:9", 3.6, 3.6],
      ["16:9", 3.6, 3.6],
      ["16:9", 5.4, 3.6],
      ["16:9", 3.6, 3.6],
    ]);
    expect(sizes(changeShape(wide, "1:1"))).toEqual([
      ["1:1", 6, 6],
      ["1:1", 6, 6],
      ["1:1", 9, 6],
      ["1:1", 6, 6],
    ]);
    // Nobody gets settings of their own for what they have in common.
    expect(wide.clips[0]).toBe(first);
    expect(changeShape(project, "1:1")).toEqual({
      ...project,
      aspect: "1:1",
    });
  });

  it("stay the same where a clip had another shape than the others", () => {
    const mixed = changeShape(project, "16:9", second.id);
    expect(sizes(mixed)[1]).toEqual(["9:16", 6, 6]);
    expect(sizes(mixed)[2]).toEqual(["16:9", 3.6, 3.6]);
    // Now the others follow, so that nothing changes for this one.
    expect(sizes(changeShape(mixed, "16:9"))[2]).toEqual(["16:9", 3.6, 3.6]);
    expect(sizes(changeShape(mixed, "4:5"))[2]).toEqual(["4:5", 6, 6]);
  });

  it("fit the shape of every clip that a template is given to", () => {
    const neon = STYLE_TEMPLATES.find(({ id }) => id === "neon")!;
    const wide = changeShape(project, "16:9");
    for (const start of [project, wide]) {
      const styled = applyStyle(start, neon.style, UPRIGHT);
      expect(matchingTemplate(styled)?.id).toBe("neon");
      const single = applyStyle(start, neon.style, UPRIGHT, second.id);
      expect(matchingTemplate(single)?.id).toBe("classic");
      expect(
        matchingTemplate(projectForClip(single, single.clips[1]))?.id,
      ).toBe("neon");
    }
    expect(applyStyle(wide, neon.style, UPRIGHT).fontSize).toBe(4.5);
    for (const [start, aspect] of [
      [project, "16:9"],
      [wide, "9:16"],
    ] as [Project, Aspect][]) {
      const mixed = applyStyle(
        changeShape(start, aspect, second.id),
        neon.style,
        UPRIGHT,
      );
      for (const clip of [undefined, ...mixed.clips])
        expect(matchingTemplate(projectForClip(mixed, clip))?.id).toBe("neon");
    }
  });

  it("are kept by presets that know which shape they are from", () => {
    const wide = { ...changeShape(project, "16:9"), fontSize: 5 };
    const preset = { id: "p", name: "Mine", ...presetFromSettings(wide) };
    const style = settingsFromPreset(preset);
    // Another shape is not a part of the style.
    expect(style).not.toHaveProperty("aspect");
    const tall = applyStyle(project, style, preset.aspect);
    expect(tall).toMatchObject({ aspect: "9:16", fontSize: 8.3 });
    expect(applyStyle(wide, style, preset.aspect).fontSize).toBe(5);
    // Older ones do not, and stay what they were.
    const old = applyStyle(wide, { fontSize: 7 }, undefined);
    expect(old.fontSize).toBe(7);
    const mixed = changeShape(project, "16:9", second.id);
    expect(sizes(applyStyle(mixed, { fontSize: 7 }, undefined))).toEqual([
      ["9:16", 7, 6],
      ["9:16", 7, 6],
      ["16:9", 7, 3.6],
      ["9:16", 7, 6],
    ]);
  });
});
