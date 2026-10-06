import { expect, it } from "vitest";
import { demoProject } from "../src/lib/demo";
import { applyAppearance, projectForClip } from "../src/lib/appearance";
import { projectSchema } from "../src/lib/storage";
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
it("rejects invalid per-clip styling when restoring a project", () => {
  const project = demoProject();
  project.clips[0].appearance = { cropY: 200 };
  expect(projectSchema.safeParse(project).success).toBe(false);
});
