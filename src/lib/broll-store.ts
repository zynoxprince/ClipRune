import { openDB, type IDBPDatabase } from "idb";
import { activeBroll } from "./broll";
import { nearestCutaways } from "./cutaways";
import { frameRect } from "./framing";
import {
  announcePictures,
  clearPicture,
  getPicture,
  holdPictures,
  isHeld,
  isMissing,
  setPicture,
} from "./picture-registry";
import { stillOf } from "./source-still";
import type { Broll, BrollFilm } from "./types";

type Item = Pick<Broll, "id" | "film">;

// These files stay on this device and are not part of project backups. A model
// can draw its pictures again from their prompt; others are chosen again.
const db = () =>
  openDB("cliprune-broll", 1, {
    upgrade(database) {
      database.createObjectStore("images");
    },
  });
async function withDatabase<T>(
  work: (database: IDBPDatabase) => Promise<T>,
): Promise<T> {
  const database = await db();
  try {
    return await work(database);
  } finally {
    database.close();
  }
}
const key = (projectId: string, id: string) => `${projectId}/${id}`;

/** Enough for the moment in which a video is not ready to be seen itself. */
const POSTER_SIDE = 960;
/** The picture itself, or the one with which a video begins. */
async function pictureOf(file: Blob, film?: BrollFilm): Promise<ImageBitmap> {
  if (!film) return createImageBitmap(file);
  const { signal } = new AbortController();
  const still = await stillOf(file, film.from ?? 0, POSTER_SIDE, signal);
  if (!still) throw new Error("This browser cannot show this video.");
  return createImageBitmap(still);
}

const beginningOf = ({ film }: Pick<Item, "film">) => film && (film.from ?? 0);
/** Where each video begins, as far as somebody has asked for its picture. */
const begins = new Map<string, number>();
function ask(item: Item) {
  const from = beginningOf(item);
  if (from !== undefined) begins.set(item.id, from);
}
/** Nobody has chosen another part of the video in the meantime. */
const isAsked = (item: Item) =>
  !item.film || begins.get(item.id) === beginningOf(item);

/** Small copies for lists, which stay because they take next to no memory. */
const thumbs = new Map<string, { canvas: HTMLCanvasElement; from?: number }>();
const THUMB_SIDE = 112;
export const getBrollThumb = (id: string) => thumbs.get(id)?.canvas;
/** A video that begins somewhere else looks different, too. */
const isOld = (item: Item) =>
  thumbs.has(item.id) && thumbs.get(item.id)!.from !== beginningOf(item);
function makeThumb(item: Item, picture: ImageBitmap) {
  if (typeof document === "undefined") return;
  const thumb = document.createElement("canvas");
  thumb.width = thumb.height = THUMB_SIDE;
  const context = thumb.getContext("2d");
  if (!context) return;
  const { width, height } = picture;
  const { sx, sy, sw, sh } = frameRect(width, height, 1, 1, "fill");
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, sx, sy, sw, sh, 0, 0, THUMB_SIDE, THUMB_SIDE);
  thumbs.set(item.id, { canvas: thumb, from: beginningOf(item) });
}

/** Files that are not stored, at least not yet. */
const unsaved = new Map<string, Blob>();
/** Shows a picture and stores it. It is there to use even if that fails. */
export async function saveBrollImage(
  projectId: string,
  id: string,
  blob: Blob,
  /** The file is a video. */
  film?: BrollFilm,
): Promise<void> {
  // Decode first so a corrupt image never replaces a good one.
  const picture = await pictureOf(blob, film);
  const release = holdPictures([id]);
  unsaved.set(id, blob);
  ask({ id, film });
  makeThumb({ id, film }, picture);
  setPicture(id, picture);
  try {
    await withDatabase((database) =>
      database.put("images", blob, key(projectId, id)),
    );
    // Without a stored copy, this one stays until the page is closed.
    unsaved.delete(id);
  } finally {
    release();
  }
}
/** Lets go of a file that is of no use after all. */
export function forgetBrollImage(id: string) {
  clearPicture(id);
  thumbs.delete(id);
  begins.delete(id);
  unsaved.delete(id);
}
/** The file of a cutaway, to play it or to read it picture by picture. */
export async function findBrollFile(
  projectId: string,
  id: string,
): Promise<Blob | undefined> {
  const file = unsaved.get(id);
  if (file || typeof indexedDB === "undefined") return file;
  return withDatabase((database) => findImage(database, projectId, id));
}

/** The stored picture, even if another copy of this project brought it. */
async function findImage(
  database: IDBPDatabase,
  projectId: string,
  id: string,
): Promise<Blob | undefined> {
  const own = key(projectId, id);
  const image = (await database.get("images", own)) as Blob | undefined;
  if (image) return image;
  // A backup becomes a project of its own when it is restored.
  const other = (await database.getAllKeys("images")).find(
    (stored) => typeof stored === "string" && stored.endsWith(`/${id}`),
  );
  if (!other) return;
  const copy = (await database.get("images", other)) as Blob | undefined;
  if (copy) await database.put("images", copy, own);
  return copy;
}

/** Decodes the stored pictures of some cutaways, one after another. */
async function decodeImages(
  projectId: string,
  items: readonly Item[],
  wanted: (item: Item) => boolean,
  use: (id: string, picture: ImageBitmap) => void,
): Promise<void> {
  if (!items.some(wanted) || typeof indexedDB === "undefined") return;
  await withDatabase(async (database) => {
    for (const item of items) {
      if (!wanted(item)) continue;
      const { id, film } = item;
      const blob =
        unsaved.get(id) ?? (await findImage(database, projectId, id));
      // An unreadable picture counts as missing and can be replaced.
      const picture = blob && (await pictureOf(blob, film).catch(() => null));
      if (!picture) {
        if (wanted(item)) setPicture(id, null);
        continue;
      }
      // Somebody may have brought another one in the meantime.
      if (wanted(item)) {
        if (!thumbs.has(id) || isOld(item)) makeThumb(item, picture);
        use(id, picture);
      } else picture.close();
    }
  });
}
let making = Promise.resolve();
/** Makes the small copies of these pictures that are not there yet. */
export function loadBrollThumbs(projectId: string, items: readonly Item[]) {
  items.forEach(ask);
  // One list after another, so that no picture is decoded twice.
  making = making.then(() =>
    decodeImages(
      projectId,
      items,
      (item) =>
        isAsked(item) &&
        !isMissing(item.id) &&
        (isOld(item) || (!thumbs.has(item.id) && !getPicture(item.id))),
      (id, picture) => {
        // It also stands in for a video that is not ready to be seen itself.
        if (getPicture(id) || isHeld(id)) return setPicture(id, picture);
        picture.close();
        announcePictures();
      },
      // A list without its pictures still tells what there is, and when.
    ).catch(() => undefined),
  );
  return making;
}

/**
 * Has the pictures of cutaways ready while somebody moves through a video.
 * They are big, so there are only ever a few of them, around the playhead.
 */
export function followBrollImages(projectId: string) {
  let near = "";
  let ready = Promise.resolve();
  let release = () => {};
  return {
    /** What to wait for if the picture at this moment is not there yet. */
    at(items: readonly Broll[], time: number): Promise<void> | undefined {
      const wanted = nearestCutaways(items, time);
      const ids = wanted.map(({ id }) => id);
      const next = [...ids].sort().join("\n");
      if (next !== near) {
        near = next;
        wanted.forEach(ask);
        const before = release;
        release = holdPictures(ids);
        before();
        // Without its database, the browser has no pictures at all.
        ready = decodeImages(
          projectId,
          wanted,
          (item) => !getPicture(item.id) && isHeld(item.id) && isAsked(item),
          setPicture,
        ).catch(() => undefined);
      }
      const shown = activeBroll(items, time);
      return shown && !getPicture(shown.id) && !isMissing(shown.id)
        ? ready
        : undefined;
    },
    release: () => release(),
  };
}

/** Which of these cutaways have no picture on this device. */
export async function withoutImage<T extends Item>(
  projectId: string,
  items: readonly T[],
): Promise<T[]> {
  const unknown = items.filter(({ id }) => !getPicture(id) && !unsaved.has(id));
  if (!unknown.length || typeof indexedDB === "undefined") return [];
  const stored = await withDatabase((database) =>
    database.getAllKeys("images"),
  );
  const ids = new Set(
    stored.map((name) => String(name).slice(String(name).indexOf("/") + 1)),
  );
  return unknown.filter(({ id }) => !ids.has(id));
}

async function deleteImages(
  projectId: string,
  unwanted: (id: string) => boolean,
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const prefix = key(projectId, "");
  await withDatabase(async (database) => {
    for (const stored of await database.getAllKeys("images")) {
      if (typeof stored !== "string" || !stored.startsWith(prefix)) continue;
      const id = stored.slice(prefix.length);
      if (!unwanted(id)) continue;
      forgetBrollImage(id);
      await database.delete("images", stored);
    }
  });
}
export const deleteProjectBrollImages = (projectId: string) =>
  deleteImages(projectId, () => true);
/** Forgets the pictures of cutaways that nothing can bring back any more. */
export function pruneBrollImages(projectId: string, used: readonly Item[]) {
  const keep = new Set(used.map(({ id }) => id));
  return deleteImages(projectId, (id) => !keep.has(id));
}
