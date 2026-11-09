import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB, openDB } from "idb";
import { demoProject } from "../src/lib/demo";
import type { AnalysisRun, Project } from "../src/lib/types";
import {
  attachProjectMedia,
  deleteProject,
  listProjects,
  loadProject,
  persistAnalysisRun,
  projectStorage,
  removeProjectMedia,
  saveProject,
} from "../src/lib/storage";
import {
  assertProjectRevision,
  getProjectSession,
  ProjectConflictError,
  ProjectSession,
} from "../src/lib/project-session";
import { MAX_PROJECT_BACKUP_BYTES } from "../src/lib/project-backup";

beforeEach(async () => {
  await deleteDB("cliprune-studio");
});

function analysis(): AnalysisRun {
  return {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    model: "test/model",
    status: "complete",
    focus: "",
    minDuration: 10,
    maxDuration: 30,
    count: 1,
    clips: [
      { id: crypto.randomUUID(), title: "Paid result", start: 0, end: 20 },
    ],
  };
}

async function externalSave(project: Project, revision: number) {
  const session = new ProjectSession(project.id, revision);
  await session.write(async (expected) => {
    const database = await openDB("cliprune-studio", 4);
    try {
      const transaction = database.transaction(
        ["metadata", "revisions"],
        "readwrite",
      );
      const actual =
        (await transaction.objectStore("revisions").get(project.id)) ?? 0;
      assertProjectRevision(project.id, expected, actual);
      await transaction.objectStore("metadata").put(project);
      await transaction.objectStore("revisions").put(expected + 1, project.id);
      await transaction.done;
      return { value: undefined, revision: expected + 1 };
    } finally {
      database.close();
    }
  });
}

async function storedRevision(id: string) {
  const database = await openDB("cliprune-studio", 4);
  try {
    return database.get("revisions", id);
  } finally {
    database.close();
  }
}

describe("atomic project revisions", () => {
  it("migrates v3 metadata as revision zero without adopting during reads", async () => {
    const project = demoProject();
    const previous = await openDB("cliprune-studio", 3, {
      upgrade(database) {
        database.createObjectStore("metadata", { keyPath: "id" });
        database.createObjectStore("media");
        database.createObjectStore("brands", { keyPath: "id" });
      },
    });
    await previous.put("metadata", project);
    await previous.put("media", new Blob(["source"]), project.id);
    previous.close();
    const snapshot = (await loadProject(project.id))!;
    expect(snapshot.project).toEqual(project);
    expect(snapshot.revision).toBe(0);
    expect(await snapshot.media!.text()).toBe("source");
    expect(getProjectSession(project.id).revision).toBe(0);
    await saveProject({ ...project, name: "First revision" });
    expect((await loadProject(project.id))!.revision).toBe(1);
    expect(await storedRevision(project.id)).toBe(1);
  });

  it.each([
    [
      "save",
      (project: Project) => saveProject({ ...project, name: "Stale edit" }),
    ],
    [
      "relink",
      (project: Project) =>
        attachProjectMedia(project.id, new Blob(["stale video"]), {
          width: 640,
          height: 360,
          fileName: "stale.mp4",
        }),
    ],
    ["remove media", (project: Project) => removeProjectMedia(project.id)],
    ["delete", (project: Project) => deleteProject(project.id)],
    [
      "AI result",
      (project: Project) => persistAnalysisRun(project.id, analysis()),
    ],
  ])(
    "rejects stale %s without changing another tab's saved data",
    async (_label, mutate) => {
      const project = demoProject();
      await saveProject(project, new Blob(["original video"]));
      const fresh = {
        ...project,
        name: "Edited elsewhere",
        analyses: [analysis()],
      };
      await externalSave(fresh, 1);
      await expect(mutate(project)).rejects.toBeInstanceOf(
        ProjectConflictError,
      );
      const after = (await loadProject(project.id))!;
      expect(after.project).toEqual(fresh);
      expect(after.revision).toBe(2);
      expect(await after.media!.text()).toBe("original video");
      expect(getProjectSession(project.id).blockedError).toBeInstanceOf(
        ProjectConflictError,
      );
    },
  );

  it("does not reset a stale editing session through list, load, or device-storage reads", async () => {
    const project = demoProject();
    await saveProject(project, new Blob(["video"]));
    await externalSave({ ...project, name: "Other tab" }, 1);
    expect((await loadProject(project.id))!.revision).toBe(2);
    expect((await listProjects())[0].name).toBe("Other tab");
    expect((await projectStorage())[0]).toMatchObject({
      revision: 2,
      videoBytes: 5,
    });
    expect(getProjectSession(project.id).revision).toBe(1);
    await expect(saveProject(project)).rejects.toBeInstanceOf(
      ProjectConflictError,
    );
  });

  it("orders overlapping same-session autosave and AI writes without losing either", async () => {
    const project = demoProject();
    await saveProject(project);
    const run = analysis();
    await Promise.all([
      saveProject({ ...project, name: "Newest title" }),
      persistAnalysisRun(project.id, run, run.clips),
    ]);
    const result = (await loadProject(project.id))!;
    expect(result.revision).toBe(3);
    expect(result.project.name).toBe("Newest title");
    expect(result.project.analyses).toEqual([run]);
    expect(result.project.clips.at(-1)).toEqual(run.clips[0]);
    expect(getProjectSession(project.id).revision).toBe(3);
  });

  it.each(["remove media", "delete"] as const)(
    "uses an independent revision for detached %s",
    async (operation) => {
      const project = demoProject();
      await saveProject(project, new Blob(["video"]));
      await externalSave({ ...project, name: "Newer saved title" }, 1);
      const mutate =
        operation === "delete" ? deleteProject : removeProjectMedia;
      await expect(mutate(project.id, 1)).rejects.toBeInstanceOf(
        ProjectConflictError,
      );
      expect(getProjectSession(project.id).blockedError).toBeNull();
      await mutate(project.id, 2);
      expect(await storedRevision(project.id)).toBe(3);
      expect(getProjectSession(project.id).revision).toBe(1);
      const result = await loadProject(project.id);
      if (operation === "delete") expect(result).toBeUndefined();
      else {
        expect(result!.media).toBeUndefined();
        expect(result!.project.name).toBe("Newer saved title");
      }
      await expect(saveProject(project)).rejects.toBeInstanceOf(
        ProjectConflictError,
      );
    },
  );

  it("keeps deletion tombstones and rejects even same-session attempts to revive a project", async () => {
    const project = demoProject();
    await saveProject(project);
    await deleteProject(project.id);
    expect(await storedRevision(project.id)).toBe(2);
    expect(await loadProject(project.id)).toBeUndefined();
    await expect(saveProject(project)).rejects.toThrow("no longer saved");
    await expect(persistAnalysisRun(project.id, analysis())).rejects.toThrow(
      "no longer saved",
    );
    await expect(
      attachProjectMedia(project.id, new Blob(["orphan"])),
    ).rejects.toThrow("no longer saved");
    expect(await storedRevision(project.id)).toBe(2);
    expect(await loadProject(project.id)).toBeUndefined();
  });

  it.each(["save", "relink"] as const)(
    "rolls back metadata and revision after a synchronous %s media clone failure",
    async (operation) => {
      const project = demoProject();
      await saveProject(project, new Blob(["original"]));
      const invalidMedia = (() => {}) as unknown as Blob;
      const failed =
        operation === "save"
          ? saveProject({ ...project, name: "Must not commit" }, invalidMedia)
          : attachProjectMedia(project.id, invalidMedia, {
              width: 640,
              height: 360,
              fileName: "must-not-commit.mp4",
            });
      await expect(failed).rejects.toMatchObject({ name: "DataCloneError" });
      const saved = (await loadProject(project.id))!;
      expect(saved.project).toEqual(project);
      expect(await saved.media!.text()).toBe("original");
      expect(saved.revision).toBe(1);
      expect(getProjectSession(project.id).revision).toBe(1);
      await saveProject({ ...project, name: "Retry succeeds" });
      expect((await loadProject(project.id))!.revision).toBe(2);
    },
  );

  it("rolls back a new project when media cannot be cloned", async () => {
    const project = demoProject();
    await expect(
      saveProject(project, (() => {}) as unknown as Blob),
    ).rejects.toMatchObject({ name: "DataCloneError" });
    expect(await loadProject(project.id)).toBeUndefined();
    expect(await storedRevision(project.id)).toBeUndefined();
    expect(getProjectSession(project.id).revision).toBe(0);
  });

  it("rolls back metadata on an asynchronous media request failure", async () => {
    const project = demoProject();
    await saveProject(project, new Blob(["original"]));
    const originalPut = IDBObjectStore.prototype.put;
    const injected = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(function (this: IDBObjectStore, value, key) {
        // add against an existing key returns a request that asynchronously fails.
        if (this.name === "media") return this.add(value, key);
        return originalPut.call(this, value, key);
      });
    try {
      await expect(
        attachProjectMedia(project.id, new Blob(["replacement"]), {
          width: 640,
          height: 360,
          fileName: "replacement.mp4",
        }),
      ).rejects.toMatchObject({ name: "ConstraintError" });
    } finally {
      injected.mockRestore();
    }
    const result = (await loadProject(project.id))!;
    expect(result.project).toEqual(project);
    expect(await result.media!.text()).toBe("original");
    expect(result.revision).toBe(1);
  });

  it("enforces the backup budget while permitting gradual repair of oversized legacy metadata", async () => {
    const project = demoProject();
    const oversized = {
      ...project,
      fileName: "x".repeat(MAX_PROJECT_BACKUP_BYTES),
    };
    await expect(saveProject(oversized)).rejects.toThrow("20 MB");
    expect(await loadProject(project.id)).toBeUndefined();
    const database = await openDB("cliprune-studio", 4);
    await database.put("metadata", oversized);
    database.close();
    await saveProject({
      ...oversized,
      fileName: oversized.fileName.slice(0, -100),
    });
    expect((await loadProject(project.id))!.revision).toBe(1);
    await expect(saveProject(oversized)).rejects.toThrow("20 MB");
    expect((await loadProject(project.id))!.revision).toBe(1);
    await saveProject(project);
    expect((await loadProject(project.id))!.project).toEqual(project);
    expect((await loadProject(project.id))!.revision).toBe(2);
  });
});
