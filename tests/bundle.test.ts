import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { bundleExports } from "../src/lib/export-bundle";
import { demoProject } from "../src/lib/demo";
describe("batch export packaging", () => {
  it("includes uniquely named videos, clip-relative captions, and a manifest", async () => {
    const project = demoProject();
    const clips = [
      { ...project.clips[0], title: "Same/title" },
      { ...project.clips[0], id: "another", title: "Same/title" },
    ];
    const blob = await bundleExports(
      project,
      clips.map((clip) => ({
        clip,
        blob: new Blob(["synthetic export"]),
        extension: "webm",
      })),
    );
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(Object.keys(files)).toHaveLength(5);
    expect(strFromU8(files["01 - Sametitle.srt"])).toContain("00:00:00,000");
    expect(files["02 - Sametitle.webm"]).toBeDefined();
    expect(JSON.parse(strFromU8(files["manifest.json"])).clips).toHaveLength(2);
  });
  it("refuses an empty bundle and honors cancellation before packing", async () => {
    const project = demoProject();
    await expect(bundleExports(project, [])).rejects.toThrow("No completed");
    const controller = new AbortController();
    controller.abort();
    await expect(
      bundleExports(
        project,
        [
          {
            clip: project.clips[0],
            blob: new Blob(["test"]),
            extension: "webm",
          },
        ],
        controller.signal,
      ),
    ).rejects.toThrow("cancelled");
  });
});
