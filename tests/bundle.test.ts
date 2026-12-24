import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { bundleExports, prepareExportBundle } from "../src/lib/export-bundle";
import {
  BATCH_ARCHIVE_MAX_BYTES,
  BATCH_MAX_CLIPS,
} from "../src/lib/export-budget";
import { demoProject } from "../src/lib/demo";
describe("batch export packaging", () => {
  it("includes uniquely named videos, clip-relative captions, and a manifest", async () => {
    const project = demoProject();
    const clips = [
      { ...project.clips[0], title: "Same/title" },
      {
        ...project.clips[0],
        id: "another",
        title: "Same/title",
        post: { title: "Read this", caption: "Now", hashtags: ["one"] },
      },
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
    // Only the clip with a post gets a text file to go with it.
    expect(Object.keys(files)).toHaveLength(6);
    expect(strFromU8(files["02 - Sametitle.txt"])).toBe(
      "Read this\n\nNow\n\n#one\n",
    );
    expect(strFromU8(files["01 - Sametitle.srt"])).toContain("00:00:00,000");
    expect(files["02 - Sametitle.webm"]).toBeDefined();
    expect(JSON.parse(strFromU8(files["manifest.json"])).clips).toHaveLength(2);
  });
  it("describes how a clip looks without repeating its logo", async () => {
    const project = demoProject();
    const clip = {
      ...project.clips[0],
      appearance: { logo: "data:image/png;base64,AAAA", logoSize: 20 },
    };
    const { entries } = prepareExportBundle(project, [
      { clip, extension: "mp4" },
    ]);
    const manifest = JSON.parse(await entries[0].blob.text());
    expect(manifest.clips[0].appearance).toEqual({ logoSize: 20 });
  });
  it("keeps the shapes of a clip together, with one set of captions", async () => {
    const project = demoProject();
    const [first, second] = project.clips;
    const post = { title: "Read this", caption: "", hashtags: [] };
    const results = (["9:16", "1:1"] as const).flatMap((shape) => [
      { clip: { ...first, title: "One", post }, shape, extension: "mp4" },
      { clip: { ...second, title: "Two" }, shape, extension: "mp4" },
    ]);
    const { entries } = prepareExportBundle(project, results);
    expect(entries.map(({ name }) => name).sort()).toEqual([
      "01 - One 1x1.mp4",
      "01 - One 9x16.mp4",
      "01 - One.srt",
      "01 - One.txt",
      "02 - Two 1x1.mp4",
      "02 - Two 9x16.mp4",
      "02 - Two.srt",
      "manifest.json",
    ]);
    const manifest = JSON.parse(await entries[0].blob.text());
    expect(manifest.clips[2]).toMatchObject({
      id: first.id,
      file: "01 - One 1x1.mp4",
    });
    // Clips are counted, not their videos.
    const many = Array.from({ length: BATCH_MAX_CLIPS }, (_, i) => ({
      ...first,
      id: `clip-${i}`,
    }));
    const videos = (clips: typeof many) =>
      clips.flatMap((clip) =>
        (["9:16", "4:5", "1:1", "16:9"] as const).map((shape) => ({
          clip,
          shape,
          extension: "webm",
        })),
      );
    expect(prepareExportBundle(project, videos(many)).entries).toHaveLength(
      BATCH_MAX_CLIPS * 5 + 1,
    );
    expect(() =>
      prepareExportBundle(project, videos([...many, { ...first, id: "51" }])),
    ).toThrow("50 clips");
  });
  it("has captions in every language, each in a file of its own", async () => {
    const project = demoProject();
    const [clip] = project.clips;
    const cues = project.cues.map((cue) => ({
      ...cue,
      translated: { Spanish: `ES ${cue.text}`, Hinglish: `HI ${cue.text}` },
    }));
    const filesOf = async (changes: Partial<typeof project>) => {
      const { entries } = prepareExportBundle(
        { ...project, cues, ...changes },
        [{ clip: { ...clip, title: "One" }, extension: "mp4" }],
      );
      const captions = entries.filter(({ name }) => name.endsWith(".srt"));
      return new Map(
        await Promise.all(
          captions.map(
            async ({ name, blob }) =>
              [name, (await blob.text()).split("\n").slice(2, 4)] as const,
          ),
        ),
      );
    };
    const { text } = project.cues.find(({ end }) => end > clip.start)!;
    // The one of the video needs no second file.
    expect(await filesOf({})).toEqual(
      new Map([
        ["01 - One.srt", [text, ""]],
        ["01 - One.hi-Latn.srt", [`HI ${text}`, ""]],
        ["01 - One.es.srt", [`ES ${text}`, ""]],
      ]),
    );
    expect(await filesOf({ captionLanguage: "Spanish" })).toEqual(
      new Map([
        ["01 - One.srt", [`ES ${text}`, ""]],
        ["01 - One.en.srt", [text, ""]],
        ["01 - One.hi-Latn.srt", [`HI ${text}`, ""]],
      ]),
    );
    const both = await filesOf({ captionSecond: "Spanish" });
    expect(both.get("01 - One.srt")).toEqual([text, `ES ${text}`]);
    expect([...both.keys()].sort()).toEqual([
      "01 - One.en.srt",
      "01 - One.es.srt",
      "01 - One.hi-Latn.srt",
      "01 - One.srt",
    ]);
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
  it("reserves exact metadata and all selected captions before allocating video bytes", async () => {
    const project = demoProject();
    project.name = "日本語のプロジェクト";
    const planned = project.clips
      .slice(0, 2)
      .map((clip) => ({ clip, extension: "webm", width: 720, height: 1280 }));
    const plan = prepareExportBundle(project, planned);
    expect(plan.entries).toHaveLength(5);
    const completed = planned.map((item, i) => ({
      ...item,
      blob: new Blob(["video".repeat(i + 1)]),
    }));
    const output = await bundleExports(project, completed);
    expect(output.size).toBe(
      plan.bytes + completed.reduce((sum, item) => sum + item.blob.size, 0),
    );
    expect(plan.remainingVideoBytes).toBe(BATCH_ARCHIVE_MAX_BYTES - plan.bytes);
    const resumed = prepareExportBundle(project, [completed[0], planned[1]]);
    expect(resumed.remainingVideoBytes).toBe(
      plan.remainingVideoBytes - completed[0].blob.size,
    );
    const partial = await bundleExports(project, [completed[0]]);
    expect(partial.size).toBeLessThan(output.size);
  });
  it("refuses a video aggregate that leaves no room for captions, names and manifest before any payload read", () => {
    const project = demoProject();
    const descriptor = { clip: project.clips[0], extension: "webm" };
    const plan = prepareExportBundle(project, [descriptor]);
    const blob = new Blob();
    Object.defineProperty(blob, "size", {
      value: plan.remainingVideoBytes + 1,
    });
    expect(() =>
      prepareExportBundle(project, [{ ...descriptor, blob }]),
    ).toThrow("size limit");
  });
  it("enforces the clip count and video format at the packaging boundary", () => {
    const project = demoProject();
    const item = { clip: project.clips[0], extension: "webm" };
    expect(() =>
      prepareExportBundle(
        project,
        Array.from({ length: BATCH_MAX_CLIPS + 1 }, (_, i) => ({
          ...item,
          clip: { ...item.clip, id: `clip-${i}` },
        })),
      ),
    ).toThrow("50 clips");
    expect(() =>
      prepareExportBundle(project, [{ ...item, extension: "../mp4" }]),
    ).toThrow("Unsupported");
  });
});
