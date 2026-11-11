import { openDB } from "idb";
import type { Broll } from "./types";
import {
  clearBrollImage,
  hasBrollImage,
  setBrollImage,
} from "./broll-registry";

// Pictures are cached on this device and are not part of project backups; the
// prompt is, so a restored project can regenerate them.
const db = () =>
  openDB("cliprune-broll", 1, {
    upgrade(database) {
      database.createObjectStore("images");
    },
  });
const key = (projectId: string, id: string) => `${projectId}/${id}`;

export async function saveBrollImage(
  projectId: string,
  id: string,
  blob: Blob,
): Promise<void> {
  // Decode first so a corrupt image never replaces a good one.
  setBrollImage(id, await createImageBitmap(blob));
  const database = await db();
  try {
    await database.put("images", blob, key(projectId, id));
  } finally {
    database.close();
  }
}

/** Decode saved pictures for these items into the renderer's registry. */
export async function loadBrollImages(
  projectId: string,
  items: readonly Broll[],
): Promise<void> {
  const missing = items.filter((item) => !hasBrollImage(item.id));
  if (!missing.length || typeof indexedDB === "undefined") return;
  const database = await db();
  try {
    for (const item of missing) {
      const blob = (await database.get("images", key(projectId, item.id))) as
        Blob | undefined;
      if (blob)
        try {
          setBrollImage(item.id, await createImageBitmap(blob));
        } catch {
          // An unreadable picture is treated as missing and can be regenerated.
        }
    }
  } finally {
    database.close();
  }
}

export async function deleteBrollImage(projectId: string, id: string) {
  clearBrollImage(id);
  const database = await db();
  try {
    await database.delete("images", key(projectId, id));
  } finally {
    database.close();
  }
}

export async function deleteProjectBrollImages(projectId: string) {
  if (typeof indexedDB === "undefined") return;
  const database = await db();
  try {
    const keys = await database.getAllKeys("images");
    for (const k of keys)
      if (typeof k === "string" && k.startsWith(`${projectId}/`)) {
        clearBrollImage(k.slice(projectId.length + 1));
        await database.delete("images", k);
      }
  } finally {
    database.close();
  }
}
