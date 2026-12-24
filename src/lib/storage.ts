import { openDB, type IDBPTransaction } from "idb";
import type { AddedSound } from "./added-sound";
import type {
  AnalysisRun,
  Clip,
  BrandPreset,
  Project,
  StoredProject,
} from "./types";
import { PROJECT_LIMITS } from "./project-limits";
import { encodedProjectBytes, projectBackupError } from "./project-backup";
import {
  assertProjectRevision,
  getProjectSession,
  nextProjectRevision,
  ProjectSession,
} from "./project-session";
export { projectSchema } from "./project-schema";
// Store lightweight edits separately so autosave never rewrites the source video.
const db = () =>
  openDB("cliprune-studio", 4, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      if (oldVersion < 2) {
        database.createObjectStore("metadata", { keyPath: "id" });
        database.createObjectStore("media");
      }
      if (oldVersion < 3)
        database.createObjectStore("brands", { keyPath: "id" });
      if (oldVersion < 4) database.createObjectStore("revisions");
      if (oldVersion === 1) {
        void (async () => {
          const legacy = transaction.objectStore("projects");
          for (const item of (await legacy.getAll()) as StoredProject[]) {
            await transaction.objectStore("metadata").put(item.project);
            if (item.media)
              await transaction
                .objectStore("media")
                .put(item.media, item.project.id);
          }
          await legacy.clear();
        })().catch(() => abortTransaction(transaction));
      }
    },
  });

async function abortTransaction(transaction: {
  abort(): void;
  done: Promise<unknown>;
}) {
  try {
    transaction.abort();
  } catch {
    // A request failure may already have aborted the transaction.
  }
  await transaction.done.catch(() => {});
}

type ProjectTransaction = IDBPTransaction<unknown, string[], "readwrite">;

function writeProject<T>(
  id: string,
  includeMedia: boolean,
  operation: (
    transaction: ProjectTransaction,
    stored: Project | undefined,
    revision: number,
  ) => Promise<T>,
  expectedRevision?: number,
): Promise<T> {
  // Detached dashboard actions use their own snapshot, never reset the editor.
  const session =
    expectedRevision === undefined
      ? getProjectSession(id)
      : new ProjectSession(id, expectedRevision);
  return session.write(async (expected) => {
    const database = await db();
    let transaction: ProjectTransaction | undefined;
    try {
      transaction = database.transaction(
        includeMedia
          ? ["metadata", "media", "revisions"]
          : ["metadata", "revisions"],
        "readwrite",
      );
      // Observe rejection immediately, including synchronous put/clone errors.
      void transaction.done.catch(() => {});
      const [revision, stored] = await Promise.all([
        transaction.objectStore("revisions").get(id),
        transaction.objectStore("metadata").get(id),
      ]);
      const actual = (revision as number | undefined) ?? 0;
      assertProjectRevision(id, expected, actual);
      const value = await operation(transaction, stored, actual);
      const next = nextProjectRevision(actual);
      await transaction.objectStore("revisions").put(next, id);
      await transaction.done;
      return { value, revision: next };
    } catch (error) {
      if (transaction) await abortTransaction(transaction);
      throw error;
    } finally {
      database.close();
    }
  });
}

function requireSaved(
  project: Project | undefined,
): asserts project is Project {
  if (!project)
    throw new Error("The project is no longer saved on this device.");
}

function checkProjectBudget(next: Project, stored?: Project) {
  const error = projectBackupError(next);
  // Existing oversized projects can be repaired without losing their data.
  if (
    error &&
    (!stored || encodedProjectBytes(next) >= encodedProjectBytes(stored))
  )
    throw new Error(error);
}
export async function listProjects(): Promise<Project[]> {
  const database = await db();
  try {
    return ((await database.getAll("metadata")) as Project[]).sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
  } finally {
    database.close();
  }
}
export async function loadProject(
  id: string,
): Promise<(StoredProject & { revision: number }) | undefined> {
  const database = await db();
  try {
    const transaction = database.transaction([
      "metadata",
      "media",
      "revisions",
    ]);
    void transaction.done.catch(() => {});
    try {
      const [project, media, revision] = await Promise.all([
        transaction.objectStore("metadata").get(id),
        transaction.objectStore("media").get(id),
        transaction.objectStore("revisions").get(id),
      ]);
      await transaction.done;
      return project ? { project, media, revision: revision ?? 0 } : undefined;
    } catch (error) {
      await abortTransaction(transaction);
      throw error;
    }
  } finally {
    database.close();
  }
}
export async function saveProject(project: Project, media?: Blob) {
  return writeProject(
    project.id,
    !!media,
    async (transaction, stored, revision) => {
      if (!stored && revision > 0) requireSaved(stored);
      checkProjectBudget(project, stored);
      await transaction.objectStore("metadata").put(project);
      if (media) await transaction.objectStore("media").put(media, project.id);
    },
  );
}
export async function deleteProject(id: string, expectedRevision?: number) {
  return writeProject(
    id,
    true,
    async (transaction, stored) => {
      requireSaved(stored);
      await transaction.objectStore("metadata").delete(id);
      await transaction.objectStore("media").delete(id);
      // The helper keeps a revision tombstone so stale snapshots cannot revive it.
    },
    expectedRevision,
  );
}
/** Styles that somebody saved, the oldest first. */
export async function listBrands(): Promise<BrandPreset[]> {
  const database = await db();
  try {
    const saved: BrandPreset[] = await database.getAll("brands");
    return saved.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  } finally {
    database.close();
  }
}
export async function saveBrand(preset: BrandPreset) {
  const database = await db();
  try {
    await database.put("brands", preset);
  } finally {
    database.close();
  }
}
export async function deleteBrand(id: string) {
  const database = await db();
  try {
    await database.delete("brands", id);
  } finally {
    database.close();
  }
}

export async function projectStorage(): Promise<
  { project: Project; videoBytes: number; revision: number }[]
> {
  const database = await db();
  try {
    const transaction = database.transaction([
      "metadata",
      "media",
      "revisions",
    ]);
    void transaction.done.catch(() => {});
    try {
      const projects = (await transaction
        .objectStore("metadata")
        .getAll()) as Project[];
      const revisions = new Map<string, number>();
      await Promise.all(
        projects.map(async (project) => {
          revisions.set(
            project.id,
            (await transaction.objectStore("revisions").get(project.id)) ?? 0,
          );
        }),
      );
      const sizes = new Map<string, number>();
      let cursor = await transaction.objectStore("media").openCursor();
      while (cursor) {
        if (cursor.value instanceof Blob)
          sizes.set(String(cursor.key), cursor.value.size);
        cursor = await cursor.continue();
      }
      await transaction.done;
      return projects
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((project) => ({
          project,
          videoBytes: sizes.get(project.id) ?? 0,
          revision: revisions.get(project.id) ?? 0,
        }));
    } catch (error) {
      await abortTransaction(transaction);
      throw error;
    }
  } finally {
    database.close();
  }
}
export async function removeProjectMedia(
  id: string,
  expectedRevision?: number,
) {
  return writeProject(
    id,
    true,
    async (transaction, stored) => {
      requireSaved(stored);
      await transaction.objectStore("media").delete(id);
    },
    expectedRevision,
  );
}

export async function attachProjectMedia(
  id: string,
  media: Blob,
  details?: Pick<Project, "width" | "height" | "fileName"> & AddedSound,
) {
  return writeProject(id, true, async (transaction, project) => {
    requireSaved(project);
    const next = {
      ...project,
      ...details,
      ...(details ? { demo: false } : {}),
      // A replacement Blob may contain different audio, even at the same duration.
      waveform: undefined,
      updatedAt: Date.now(),
    } as Project;
    checkProjectBudget(next, project);
    await transaction.objectStore("metadata").put(next);
    await transaction.objectStore("media").put(media, id);
  });
}

// Update only generation fields so a late result cannot overwrite newer editing work.
export async function persistAnalysisRun(
  id: string,
  run: AnalysisRun,
  clips: Clip[] = [],
) {
  return writeProject(id, false, async (transaction, stored) => {
    requireSaved(stored);
    const runs = stored.analyses ?? [];
    const replacesRun = runs.some((r) => r.id === run.id);
    if (!replacesRun && runs.length >= PROJECT_LIMITS.analysisRuns)
      throw new Error(
        `This project already has ${PROJECT_LIMITS.analysisRuns.toLocaleString("en-US")} AI analyses. Back up the completed results before leaving.`,
      );
    const existing = new Set(stored.clips.map((c) => c.id));
    const additions = clips.filter((clip) => {
      if (existing.has(clip.id)) return false;
      existing.add(clip.id);
      return true;
    });
    const next = {
      ...stored,
      analyses: replacesRun
        ? runs.map((r) => (r.id === run.id ? run : r))
        : [...runs, run],
      clips:
        stored.clips.length + additions.length <= PROJECT_LIMITS.clips
          ? [...stored.clips, ...additions]
          : stored.clips,
    };
    checkProjectBudget(next, stored);
    await transaction.objectStore("metadata").put(next);
  });
}
