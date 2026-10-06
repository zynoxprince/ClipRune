import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import { openDB, deleteDB } from "idb";
import { demoProject } from "../src/lib/demo";
import { PROJECT_LIMITS } from "../src/lib/project-limits";
import {
  encodedProjectBytes,
  MAX_PROJECT_BACKUP_BYTES,
} from "../src/lib/project-backup";
import {
  listProjects,
  loadProject,
  saveProject,
  deleteProject,
} from "../src/lib/storage";
it("migrates legacy projects, preserves media on autosave, and deletes all project data", async () => {
  await deleteDB("openclip-studio");
  const old = await openDB("openclip-studio", 1, {
    upgrade(db) {
      db.createObjectStore("projects", { keyPath: "project.id" });
    },
  });
  const project = demoProject();
  const media = new Blob(["source video"], { type: "video/mp4" });
  await old.put("projects", { project, media });
  old.close();
  expect((await listProjects())[0].id).toBe(project.id);
  expect(await (await loadProject(project.id))?.media?.text()).toBe(
    "source video",
  );
  await saveProject({ ...project, name: "Edited title" });
  expect((await loadProject(project.id))?.project.name).toBe("Edited title");
  expect(await (await loadProject(project.id))?.media?.text()).toBe(
    "source video",
  );
  await deleteProject(project.id);
  expect(await listProjects()).toEqual([]);
  expect(await loadProject(project.id)).toBeUndefined();
});

it("keeps reusable caption presets independent of project deletion", async () => {
  const { listBrands, saveBrand, deleteBrand } =
    await import("../src/lib/storage");
  const project = demoProject();
  const brand = {
    id: "brand-test",
    name: "Channel style",
    captionStyle: project.captionStyle,
    accent: "#ff00aa",
    fontSize: 8,
    captionPosition: 70,
  };
  await saveBrand(brand);
  await saveProject(project);
  await deleteProject(project.id);
  expect(await listBrands()).toContainEqual(brand);
  await deleteBrand(brand.id);
  expect((await listBrands()).some((b) => b.id === brand.id)).toBe(false);
});

it("removes and reattaches source media without overwriting newer edits", async () => {
  const { projectStorage, removeProjectMedia, attachProjectMedia } =
    await import("../src/lib/storage");
  const project = demoProject();
  await saveProject(project, new Blob(["original video"]));
  expect(
    (await projectStorage()).find((item) => item.project.id === project.id)
      ?.videoBytes,
  ).toBe(14);
  await removeProjectMedia(project.id);
  expect((await loadProject(project.id))?.media).toBeUndefined();
  expect((await loadProject(project.id))?.project.cues).toEqual(project.cues);
  await saveProject({
    ...project,
    name: "Newer title",
    waveform: { duration: project.duration, peaks: [0.2, 0.8] },
  });
  await attachProjectMedia(project.id, new Blob(["reattached"]));
  expect((await loadProject(project.id))?.project.name).toBe("Newer title");
  expect((await loadProject(project.id))?.project.waveform).toBeUndefined();
  expect(await (await loadProject(project.id))?.media?.text()).toBe(
    "reattached",
  );
  await deleteProject(project.id);
  await expect(
    attachProjectMedia(project.id, new Blob(["orphan"])),
  ).rejects.toThrow("no longer saved");
});

it("rejects oversized replacement metadata without changing the saved source video", async () => {
  const { attachProjectMedia } = await import("../src/lib/storage");
  const originalProject = demoProject();
  const project = {
    ...originalProject,
    fileName: "original.mp4",
    waveform: { duration: originalProject.duration, peaks: [0.2, 0.8] },
  };
  const original = new Blob(["original source"]);
  await saveProject(project, original);
  const before = (await loadProject(project.id))!.project;
  await expect(
    attachProjectMedia(project.id, new Blob(["replacement source"]), {
      width: 1920,
      height: 1080,
      fileName: "x".repeat(
        MAX_PROJECT_BACKUP_BYTES - encodedProjectBytes(project) + 100,
      ),
    }),
  ).rejects.toThrow("20 MB");
  const after = (await loadProject(project.id))!;
  expect(after.project).toEqual(before);
  expect(await after.media!.text()).toBe("original source");
  await deleteProject(project.id);
});

it("late AI persistence merges only generation fields and never resurrects a deleted project", async () => {
  const { persistAnalysisRun } = await import("../src/lib/storage");
  const project = demoProject();
  const clip = { id: "ai-clip", title: "Generated clip", start: 0, end: 20 };
  const run = {
    id: "analysis-run",
    createdAt: Date.now(),
    model: "test/model",
    status: "complete" as const,
    focus: "",
    minDuration: 15,
    maxDuration: 60,
    count: 1,
    clips: [clip],
  };
  await saveProject({ ...project, name: "Newer edit", cropX: 23 });
  await persistAnalysisRun(project.id, run, [clip]);
  await persistAnalysisRun(project.id, run, [clip]);
  const saved = (await loadProject(project.id))!.project;
  expect(saved.name).toBe("Newer edit");
  expect(saved.cropX).toBe(23);
  expect(saved.clips.filter((c) => c.id === clip.id)).toHaveLength(1);
  expect(saved.analyses).toEqual([run]);
  await deleteProject(project.id);
  await expect(persistAnalysisRun(project.id, run, [clip])).rejects.toThrow(
    "no longer saved",
  );
  expect(await loadProject(project.id)).toBeUndefined();
});

it("retains paid analysis results without partially inserting clips beyond the project limit", async () => {
  const { persistAnalysisRun } = await import("../src/lib/storage");
  const project = demoProject();
  const clips = Array.from({ length: PROJECT_LIMITS.clips - 1 }, (_, i) => ({
    id: `existing-${i}`,
    title: "Existing clip",
    start: 0,
    end: 20,
  }));
  const generated = [
    { id: "new-1", title: "First suggestion", start: 0, end: 20 },
    { id: "new-2", title: "Second suggestion", start: 20, end: 40 },
  ];
  const run = {
    id: "bounded-run",
    createdAt: Date.now(),
    model: "test/model",
    status: "complete" as const,
    focus: "",
    minDuration: 15,
    maxDuration: 60,
    count: 2,
    clips: generated,
  };
  await saveProject({ ...project, clips });
  await persistAnalysisRun(project.id, run, generated);
  const saved = (await loadProject(project.id))!.project;
  expect(saved.clips).toEqual(clips);
  expect(saved.analyses).toEqual([run]);

  await saveProject({ ...saved, clips: saved.clips.slice(1) });
  await persistAnalysisRun(project.id, run, [...generated, generated[0]]);
  await persistAnalysisRun(project.id, run, generated);
  const retried = (await loadProject(project.id))!.project;
  expect(retried.clips).toHaveLength(PROJECT_LIMITS.clips);
  expect(retried.clips.filter((c) => c.id === generated[0].id)).toHaveLength(1);
  expect(retried.analyses).toEqual([run]);
  await deleteProject(project.id);
});

it("can finish an existing analysis at the history limit but rejects a new history entry", async () => {
  const { persistAnalysisRun } = await import("../src/lib/storage");
  const project = demoProject();
  const run = {
    id: "run-0",
    createdAt: Date.now(),
    model: "test/model",
    status: "pending" as const,
    focus: "",
    minDuration: 15,
    maxDuration: 60,
    count: 1,
    clips: [],
  };
  await saveProject({
    ...project,
    analyses: Array.from({ length: PROJECT_LIMITS.analysisRuns }, (_, i) => ({
      ...run,
      id: `run-${i}`,
    })),
  });
  const completed = { ...run, status: "complete" as const };
  await persistAnalysisRun(project.id, completed);
  await expect(
    persistAnalysisRun(project.id, { ...completed, id: "one-too-many" }),
  ).rejects.toThrow("already has 1,000 AI analyses");
  const saved = (await loadProject(project.id))!.project;
  expect(saved.analyses).toHaveLength(PROJECT_LIMITS.analysisRuns);
  expect(saved.analyses![0]).toEqual(completed);
  expect(saved.clips).toEqual(project.clips);
  await deleteProject(project.id);
});
