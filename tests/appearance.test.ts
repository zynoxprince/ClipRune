import { expect, it } from "vitest";
import { demoProject } from "../src/lib/demo";
import {
  applyAppearance,
  hasOwnStyle,
  ownSettings,
  projectForClip,
  withoutOwnSettings,
} from "../src/lib/appearance";
import { projectSchema } from "../src/lib/storage";
import type { SplitKeyframe } from "../src/lib/types";
it("applies clip-only styling without changing defaults or sibling clips", () => {
  const original = demoProject();
  const result = applyAppearance(
    original,
    { aspect: "1:1", captionStyle: "clean" },
    original.clips[0].id,
  );
  expect(result.aspect).toBe("9:16");
  expect(projectForClip(result, result.clips[0]).aspect).toBe("1:1");
  expect(projectForClip(result, result.clips[1]).aspect).toBe("9:16");
  expect(original.clips[0].appearance).toBeUndefined();
  expect(
    projectSchema.parse(JSON.parse(JSON.stringify(result))).clips[0].appearance,
  ).toEqual({ aspect: "1:1", captionStyle: "clean" });
});
it("global styling clears matching overrides but retains other custom settings", () => {
  const base = demoProject();
  const custom = applyAppearance(
    base,
    { aspect: "1:1", accent: "#ff0000" },
    base.clips[0].id,
  );
  const global = applyAppearance(custom, { accent: "#00ff00" });
  expect(global.clips[0].appearance).toEqual({ aspect: "1:1" });
  expect(projectForClip(global, global.clips[0]).accent).toBe("#00ff00");
  const reset = applyAppearance(global, { aspect: "4:5" });
  expect(reset.clips[0].appearance).toBeUndefined();
  expect(projectForClip(reset, reset.clips[0]).aspect).toBe("4:5");
});
it("keeps a clip's own sound apart from its own look", () => {
  const base = demoProject();
  const id = base.clips[0].id;
  const styled = applyAppearance(base, { accent: "#ff0000" }, id);
  expect(ownSettings(styled.clips[0], "sound", base)).toBeUndefined();
  const { clips } = applyAppearance(styled, { volume: 80, music: null }, id);
  expect(ownSettings(clips[0], "picture", base)).toEqual({
    accent: "#ff0000",
  });
  // No music at all is a decision, too.
  expect(ownSettings(clips[0], "sound", base)).toEqual({
    volume: 80,
    music: null,
  });
  expect(ownSettings(clips[1], "sound", base)).toBeUndefined();
  expect(ownSettings(undefined, "sound", base)).toBeUndefined();
});
it("goes back to the project without forgetting which views are seen when", () => {
  const base = demoProject();
  const id = base.clips[0].id;
  const splitScenes = [{ time: 3, only: 1 as const }];
  const { clips } = applyAppearance(
    base,
    { accent: "#ff0000", volume: 80, splitScenes },
    id,
  );
  expect(withoutOwnSettings(clips[0], "picture", base)).toEqual({
    volume: 80,
    splitScenes,
  });
  expect(withoutOwnSettings(clips[0], "sound", base)).toEqual({
    accent: "#ff0000",
    splitScenes,
  });
  // Nobody has to go back to the project because of them.
  const [scenic] = applyAppearance(base, { splitScenes }, id).clips;
  expect(ownSettings(scenic, "picture", base)).toBeUndefined();
  expect(withoutOwnSettings(scenic, "picture", base)).toEqual({ splitScenes });
  expect(withoutOwnSettings(clips[1], "picture", base)).toBeUndefined();
});
it("goes back to the look of the project without losing sight of faces", () => {
  const base = demoProject();
  const id = base.clips[0].id;
  const cropKeyframes = [{ time: 0, x: 20, y: 50 }];
  const splitKeyframes: SplitKeyframe[] = [
    {
      time: 0,
      parts: [
        { x: 20, y: 50 },
        { x: 80, y: 50 },
      ],
    },
  ];
  const [framed] = applyAppearance(base, { cropKeyframes }, id).clips;
  // Nobody has chosen anything here that others don't have.
  expect(ownSettings(framed, "picture", base)).toBeUndefined();
  const [styled] = applyAppearance(
    base,
    { accent: "#ff0000", cropKeyframes, splitKeyframes },
    id,
  ).clips;
  expect(ownSettings(styled, "picture", base)).toEqual({ accent: "#ff0000" });
  expect(withoutOwnSettings(styled, "picture", base)).toEqual({
    cropKeyframes,
    splitKeyframes,
  });
  // A project with focus points of its own has something to go back to.
  const aimed = { ...base, cropKeyframes: [{ time: 0, x: 70, y: 50 }] };
  expect(ownSettings(framed, "picture", aimed)).toEqual({ cropKeyframes });
  expect(withoutOwnSettings(framed, "picture", aimed)).toBeUndefined();
  expect(withoutOwnSettings(styled, "picture", aimed)).toEqual({
    splitKeyframes,
  });
});
it("does not take focus points for a style that somebody gave a clip", () => {
  const { clips } = applyAppearance(
    demoProject(),
    { cropKeyframes: [{ time: 0, x: 20, y: 50 }] },
    demoProject().clips[0].id,
  );
  expect(clips[0].appearance).toBeDefined();
  expect(hasOwnStyle(clips[0].appearance)).toBe(false);
  expect(hasOwnStyle({ ...clips[0].appearance, accent: "#ff0000" })).toBe(true);
  expect(hasOwnStyle(clips[1].appearance)).toBe(false);
});
it("rejects invalid per-clip styling when restoring a project", () => {
  const project = demoProject();
  project.clips[0].appearance = { cropY: 200 };
  expect(projectSchema.safeParse(project).success).toBe(false);
});

it("inherits crop motion unless a clip explicitly disables it, and restores inheritance on reset", () => {
  const project = {
    ...demoProject(),
    cropKeyframes: [
      { time: 0, x: 20, y: 30 },
      { time: 72, x: 80, y: 70 },
    ],
  };
  const clip = {
    ...project.clips[0],
    appearance: { cropKeyframes: undefined, accent: "#ff0000" },
  };
  expect(projectForClip(project, clip).cropKeyframes).toEqual(
    project.cropKeyframes,
  );
  expect(
    projectForClip(project, {
      ...clip,
      appearance: { ...clip.appearance, cropKeyframes: [] },
    }).cropKeyframes,
  ).toEqual([]);
  expect(
    projectForClip(project, { ...clip, appearance: undefined }).cropKeyframes,
  ).toEqual(project.cropKeyframes);
});

it("replaces the whole clip crop track without merging parent or previous points", () => {
  const project = {
    ...demoProject(),
    cropKeyframes: [{ time: 0, x: 50, y: 50 }],
  };
  const firstTrack = [
    { time: 11, x: 10, y: 20 },
    { time: 35, x: 90, y: 80 },
  ];
  const custom = applyAppearance(
    project,
    { cropKeyframes: firstTrack },
    project.clips[0].id,
  );
  const replacement = [{ time: 23.125, x: 40, y: 60 }];
  const updated = applyAppearance(
    custom,
    { cropKeyframes: replacement },
    project.clips[0].id,
  );
  expect(projectForClip(updated, updated.clips[0]).cropKeyframes).toEqual(
    replacement,
  );
  expect(projectForClip(updated, updated.clips[1]).cropKeyframes).toEqual(
    project.cropKeyframes,
  );
  expect(custom.clips[0].appearance?.cropKeyframes).toEqual(firstTrack);
  expect(project.clips[0].appearance).toBeUndefined();
});

it("global static framing clears clip crop overrides and preserves unrelated styling", () => {
  const project = demoProject();
  const custom = applyAppearance(
    project,
    {
      cropX: 15,
      cropY: 25,
      cropKeyframes: [{ time: 12.5, x: 80, y: 10 }],
      aspect: "1:1",
      accent: "#ff0000",
    },
    project.clips[0].id,
  );
  const global = applyAppearance(custom, {
    cropX: 60,
    cropY: 40,
    cropKeyframes: [],
  });
  expect(global.clips[0].appearance).toEqual({
    aspect: "1:1",
    accent: "#ff0000",
  });
  expect(projectForClip(global, global.clips[0])).toMatchObject({
    cropX: 60,
    cropY: 40,
    cropKeyframes: [],
    aspect: "1:1",
    accent: "#ff0000",
  });
});
