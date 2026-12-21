import { openDB } from "idb";

// Covers are small pictures for the project list. They can be made again from
// the video, so they live apart from projects and never block saving one.
const db = () =>
  openDB("cliprune-covers", 1, {
    upgrade(database) {
      database.createObjectStore("covers");
    },
  });

export async function saveCover(projectId: string, image: Blob) {
  const database = await db();
  try {
    await database.put("covers", image, projectId);
  } finally {
    database.close();
  }
}

export async function loadCovers(
  projectIds: readonly string[],
): Promise<Map<string, Blob>> {
  const covers = new Map<string, Blob>();
  if (!projectIds.length || typeof indexedDB === "undefined") return covers;
  const database = await db();
  try {
    for (const id of projectIds) {
      const image: unknown = await database.get("covers", id);
      if (image instanceof Blob) covers.set(id, image);
    }
  } finally {
    database.close();
  }
  return covers;
}

/** Forget the covers of projects that no longer exist. */
export async function keepCovers(projectIds: readonly string[]) {
  if (typeof indexedDB === "undefined") return;
  const known = new Set<IDBValidKey>(projectIds);
  const database = await db();
  try {
    for (const key of await database.getAllKeys("covers"))
      if (!known.has(key)) await database.delete("covers", key);
  } finally {
    database.close();
  }
}
