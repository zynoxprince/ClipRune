/**
 * Decoded pictures: cutaways by their id, logos by their data URL. The renderer
 * reads this synchronously for every frame, so pictures are decoded before they
 * are shown or exported. They are big, so a picture that somebody has held is
 * dropped when nobody holds it any more.
 */
const pictures = new Map<string, ImageBitmap | null>();
const holders = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

export const getPicture = (id: string): ImageBitmap | undefined =>
  pictures.get(id) ?? undefined;
/** Somebody looked for this picture, and it is not on this device. */
export const isMissing = (id: string) => pictures.get(id) === null;
/** Changes whenever a picture has come or gone. */
export const pictureVersion = () => version;
export function onPictureChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export function announcePictures() {
  version++;
  for (const listener of listeners) listener();
}

/** Null stands for a picture that is not on this device. */
export function setPicture(id: string, picture: ImageBitmap | null) {
  const before = pictures.get(id);
  if (before === picture) return;
  before?.close();
  pictures.set(id, picture);
  announcePictures();
}
export function clearPicture(id: string) {
  const picture = pictures.get(id);
  if (!pictures.delete(id)) return;
  picture?.close();
  announcePictures();
}

/** Long enough that going back and forth does not decode everything again. */
export const HOLD_MS = 3_000;
export const isHeld = (id: string) => holders.has(id);
/** Keeps these pictures, as soon as they are there, until the result is called. */
export function holdPictures(ids: readonly string[]): () => void {
  for (const id of ids) holders.set(id, (holders.get(id) ?? 0) + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    for (const id of ids) {
      const left = (holders.get(id) ?? 1) - 1;
      if (left) holders.set(id, left);
      else holders.delete(id);
    }
    setTimeout(() => {
      for (const id of ids) if (!isHeld(id) && getPicture(id)) clearPicture(id);
    }, HOLD_MS);
  };
}
