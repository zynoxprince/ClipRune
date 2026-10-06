import { openDB } from "idb";
import { z } from "zod";
import type {
  AnalysisRun,
  Clip,
  BrandPreset,
  Project,
  StoredProject,
} from "./types";
import { LANGUAGES } from "./translation";
import { PROJECT_LIMITS } from "./project-limits";
// Store lightweight edits separately so autosave never rewrites the source video.
const db = () =>
  openDB("openclip-studio", 3, {
    upgrade(database, oldVersion, _newVersion, transaction) {
      if (oldVersion < 2) {
        database.createObjectStore("metadata", { keyPath: "id" });
        database.createObjectStore("media");
      }
      if (oldVersion < 3)
        database.createObjectStore("brands", { keyPath: "id" });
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
        })().catch(() => transaction.abort());
      }
    },
  });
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
): Promise<StoredProject | undefined> {
  const database = await db();
  try {
    const transaction = database.transaction(["metadata", "media"]);
    const [project, media] = await Promise.all([
      transaction.objectStore("metadata").get(id),
      transaction.objectStore("media").get(id),
    ]);
    return project ? { project, media } : undefined;
  } finally {
    database.close();
  }
}
export async function saveProject(project: Project, media?: Blob) {
  const database = await db();
  try {
    const transaction = database.transaction(
      media ? ["metadata", "media"] : ["metadata"],
      "readwrite",
    );
    await transaction.objectStore("metadata").put(project);
    if (media) await transaction.objectStore("media").put(media, project.id);
    await transaction.done;
  } finally {
    database.close();
  }
}
export async function deleteProject(id: string) {
  const database = await db();
  try {
    const transaction = database.transaction(
      ["metadata", "media"],
      "readwrite",
    );
    await Promise.all([
      transaction.objectStore("metadata").delete(id),
      transaction.objectStore("media").delete(id),
    ]);
    await transaction.done;
  } finally {
    database.close();
  }
}
export async function listBrands(): Promise<BrandPreset[]> {
  const database = await db();
  try {
    return await database.getAll("brands");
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
const seconds = z.number().finite().nonnegative();
const cue = z
  .object({
    id: z.string(),
    start: seconds,
    end: seconds,
    text: z.string().max(PROJECT_LIMITS.captionCharacters),
  })
  .refine((c) => c.end > c.start);
const visualSchema = z.object({
  aspect: z.enum(["9:16", "1:1", "16:9", "4:5"]),
  captionStyle: z.enum(["pop", "clean", "boxed", "serif", "karaoke", "none"]),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  captionPosition: z.number().min(10).max(90),
  fontSize: z.number().min(3).max(12),
  cropX: z.number().min(0).max(100),
  cropY: z.number().min(0).max(100).optional(),
  frameMode: z.enum(["fill", "fit"]).optional(),
  frameBackground: z.enum(["blur", "solid"]).optional(),
  backgroundColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});
const clip = z
  .object({
    id: z.string(),
    title: z.string().max(PROJECT_LIMITS.clipTitleCharacters),
    start: seconds,
    end: seconds,
    score: z.number().min(0).max(100).optional(),
    reason: z.string().optional(),
    hook: z.string().optional(),
    appearance: visualSchema.partial().optional(),
  })
  .refine((c) => c.end > c.start);
export const projectSchema = z
  .object({
    id: z.string(),
    name: z.string().max(PROJECT_LIMITS.projectNameCharacters),
    createdAt: seconds,
    updatedAt: seconds,
    duration: z.number().positive().max(86400),
    fileName: z.string(),
    width: z.number().positive(),
    height: z.number().positive(),
    cues: z.array(cue).max(PROJECT_LIMITS.cues),
    clips: z.array(clip).max(PROJECT_LIMITS.clips),
    ...visualSchema.shape,
    demo: z.boolean().optional(),
    waveform: z
      .object({
        peaks: z.array(z.number().min(0).max(1)).min(1).max(4096),
        duration: z.number().positive().max(86400),
      })
      .optional(),
    translations: z
      .array(
        z
          .object({
            id: z.string(),
            createdAt: seconds,
            model: z.string().max(150),
            language: z.enum(LANGUAGES),
            source: z.array(cue).min(1).max(500),
            translated: z
              .array(
                z.object({
                  id: z.string(),
                  text: z.string().trim().min(1).max(4000),
                }),
              )
              .max(500),
            status: z.enum(["pending", "complete", "error", "cancelled"]),
            error: z.string().optional(),
            cost: seconds.optional(),
          })
          .refine(
            (r) =>
              new Set(r.source.map((c) => c.id)).size === r.source.length &&
              new Set(r.translated.map((c) => c.id)).size ===
                r.translated.length &&
              r.translated.every((c) => r.source.some((s) => s.id === c.id)) &&
              r.source.every(
                (c) => c.text.trim().length > 0 && c.text.length <= 4000,
              ) &&
              r.source.reduce((n, c) => n + c.text.length, 0) <= 50000,
            "Invalid translation history",
          ),
      )
      .max(10)
      .optional(),
    analyses: z
      .array(
        z.object({
          id: z.string(),
          createdAt: seconds,
          model: z.string().max(150),
          status: z.enum(["pending", "complete", "error", "cancelled"]),
          focus: z.string().max(1000),
          minDuration: seconds,
          maxDuration: seconds,
          count: z.number().int().min(1).max(10),
          clips: z.array(clip).max(10),
          error: z.string().optional(),
          usage: z
            .object({
              promptTokens: seconds.optional(),
              completionTokens: seconds.optional(),
              cost: seconds.optional(),
            })
            .optional(),
        }),
      )
      .max(PROJECT_LIMITS.analysisRuns)
      .optional(),
  })
  .refine(
    (p) =>
      p.cues.every((c) => c.end <= p.duration + 0.1) &&
      p.clips.every((c) => c.end <= p.duration + 0.1) &&
      (p.analyses ?? []).every((run) =>
        run.clips.every((c) => c.end <= p.duration + 0.1),
      ) &&
      (p.translations ?? []).every((run) =>
        run.source.every((c) => c.end <= p.duration + 0.1),
      ),
    "Timestamps exceed video duration",
  );

export async function projectStorage(): Promise<
  { project: Project; videoBytes: number }[]
> {
  const database = await db();
  try {
    const transaction = database.transaction(["metadata", "media"]);
    const projects = (await transaction
      .objectStore("metadata")
      .getAll()) as Project[];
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
      .map((project) => ({ project, videoBytes: sizes.get(project.id) ?? 0 }));
  } finally {
    database.close();
  }
}
export async function removeProjectMedia(id: string) {
  const database = await db();
  try {
    await database.delete("media", id);
  } finally {
    database.close();
  }
}

export async function attachProjectMedia(id: string, media: Blob) {
  const database = await db();
  try {
    const transaction = database.transaction(
      ["metadata", "media"],
      "readwrite",
    );
    const project = await transaction.objectStore("metadata").get(id);
    if (!project) {
      await transaction.done;
      throw new Error("The project is no longer saved on this device.");
    }
    await transaction.objectStore("media").put(media, id);
    await transaction.done;
  } finally {
    database.close();
  }
}

// Update only generation fields so a late result cannot overwrite newer editing work.
export async function persistAnalysisRun(
  id: string,
  run: AnalysisRun,
  clips: Clip[] = [],
) {
  const database = await db();
  try {
    const transaction = database.transaction("metadata", "readwrite");
    const stored = (await transaction.store.get(id)) as Project | undefined;
    if (stored) {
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
      await transaction.store.put({
        ...stored,
        analyses: replacesRun
          ? runs.map((r) => (r.id === run.id ? run : r))
          : [...runs, run],
        clips:
          stored.clips.length + additions.length <= PROJECT_LIMITS.clips
            ? [...stored.clips, ...additions]
            : stored.clips,
      });
    }
    await transaction.done;
  } finally {
    database.close();
  }
}
