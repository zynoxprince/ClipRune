import { dataUrlToBlob } from "./broll";
import { getPicture, setPicture } from "./picture-registry";

const loading = new Map<string, Promise<void>>();
/**
 * Decodes a picture that is stored as a data URL, for the renderer to draw.
 * The problem is what to tell somebody whose picture cannot be read.
 */
export function loadDataPicture(
  url: string | undefined,
  problem: string,
): Promise<void> {
  if (!url || getPicture(url)) return Promise.resolve();
  const started = loading.get(url);
  if (started) return started;
  const job = Promise.resolve()
    .then(() => createImageBitmap(dataUrlToBlob(url)))
    .then(
      (picture) => setPicture(url, picture),
      () => {
        throw new Error(problem);
      },
    )
    .finally(() => loading.delete(url));
  loading.set(url, job);
  return job;
}
