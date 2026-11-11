/**
 * Decoded B-roll pictures by id. The renderer reads this synchronously for
 * every frame, so images are decoded once when a project opens or when they
 * are generated, never during preview or export.
 */
const images = new Map<string, ImageBitmap>();

export const getBrollImage = (id: string) => images.get(id);
export const hasBrollImage = (id: string) => images.has(id);
export function setBrollImage(id: string, bitmap: ImageBitmap) {
  images.get(id)?.close();
  images.set(id, bitmap);
}
export function clearBrollImage(id: string) {
  images.get(id)?.close();
  images.delete(id);
}
