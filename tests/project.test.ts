import { describe, it, expect } from "vitest";
import { demoProject } from "../src/lib/demo";
import { projectSchema } from "../src/lib/storage";
import { outputSize } from "../src/lib/render";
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
  it("uses encoder-friendly even output dimensions", () => {
    const p = demoProject();
    for (const aspect of ["9:16", "1:1", "16:9", "4:5"] as const) {
      const size = outputSize({ ...p, aspect });
      expect(size.width % 2).toBe(0);
      expect(size.height % 2).toBe(0);
    }
  });
});
