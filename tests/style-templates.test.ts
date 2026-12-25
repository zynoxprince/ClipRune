import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { demoProject } from "../src/lib/demo";
import { projectSchema } from "../src/lib/project-schema";
import {
  DEFAULT_STYLE,
  matchingTemplate,
  presetFromSettings,
  settingsFromPreset,
  STYLE_KEYS,
  STYLE_TEMPLATES,
} from "../src/lib/style-templates";

describe("style templates", () => {
  it("are complete, unique and accepted by the project format", () => {
    expect(new Set(STYLE_TEMPLATES.map((t) => t.id)).size).toBe(
      STYLE_TEMPLATES.length,
    );
    for (const { id, style } of STYLE_TEMPLATES) {
      expect(Object.keys(style).sort(), id).toEqual([...STYLE_KEYS].sort());
      const project = applyAppearance(demoProject(), style);
      expect(projectSchema.safeParse(project).success, id).toBe(true);
      expect(matchingTemplate(project)?.id).toBe(id);
    }
  });
  it("recognizes a new project as the classic look", () => {
    expect(matchingTemplate(demoProject())?.id).toBe("classic");
    expect(matchingTemplate({ ...demoProject(), fontSize: 9 })).toBeUndefined();
  });
  it("leaves nothing behind when switching, even on a single clip", () => {
    const project = applyAppearance(
      demoProject(),
      STYLE_TEMPLATES.find((t) => t.id === "neon")!.style,
    );
    const id = project.clips[0].id;
    const reset = applyAppearance(project, DEFAULT_STYLE, id);
    const clip = projectForClip(reset, reset.clips[0]);
    expect(matchingTemplate(clip)?.id).toBe("classic");
    expect(clip.look).toBe("none");
    expect(matchingTemplate(projectForClip(reset, reset.clips[1]))?.id).toBe(
      "neon",
    );
  });
  it("never touches the crop, the shape or the creator's handle", () => {
    for (const key of [
      "aspect",
      "cropX",
      "cropZoom",
      "frameMode",
      "handle",
      "cropKeyframes",
    ])
      expect(STYLE_KEYS).not.toContain(key);
  });
});

describe("brand presets", () => {
  it("carry the whole look and the handle to another project", () => {
    const source = {
      ...applyAppearance(
        demoProject(),
        STYLE_TEMPLATES.find((t) => t.id === "retro")!.style,
      ),
      handle: "@studio",
      handlePosition: "bottom-right" as const,
      logo: "data:image/png;base64,AAAA",
      logoSize: 24,
      // This belongs to a room, and not to a style.
      behindPeople: "blur" as const,
      waveStyle: "ribbon" as const,
      waveColor: "#ff8800",
      wavePosition: 30,
      captionSpeakers: true,
      captionNames: false,
      cropX: 12,
    };
    const preset = { id: "p", name: "Mine", ...presetFromSettings(source) };
    const target = applyAppearance(demoProject(), settingsFromPreset(preset));
    expect(matchingTemplate(target)?.id).toBe("retro");
    expect(target).toMatchObject({
      handle: "@studio",
      handlePosition: "bottom-right",
      logo: "data:image/png;base64,AAAA",
      logoSize: 24,
      waveStyle: "ribbon",
      waveColor: "#ff8800",
      captionSpeakers: true,
      captionNames: false,
      cropX: 50,
    });
    // This depends on what else is in the frame.
    expect(target.wavePosition).toBeUndefined();
    expect(target.behindPeople).toBeUndefined();
  });
  it("from older versions still change only what they stored", () => {
    expect(
      settingsFromPreset({
        id: "old",
        name: "Old",
        captionStyle: "clean",
        accent: "#ffffff",
        captionPosition: 50,
        fontSize: 7,
      }),
    ).toEqual({
      captionStyle: "clean",
      accent: "#ffffff",
      captionPosition: 50,
      fontSize: 7,
    });
  });
});
