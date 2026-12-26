import { isOffline } from "./connection";
import type { SpeechModel } from "./speech-models";

/** Where Transformers.js keeps what it has downloaded, and so does this. */
export const MODEL_STORE = "transformers-cache";

/** Only the files of one snapshot are ever used. */
export const addressOf = (
  { repository, revision }: SpeechModel,
  path: string,
): string => `https://huggingface.co/${repository}/resolve/${revision}/${path}`;

/** How often a connection may break without anything coming in between. */
const MAX_ATTEMPTS = 5;
/** Before trying again; tests shrink it. */
export const downloadPolicy = { baseDelayMs: 1000 };
/** There is no use in asking for it again. */
class RefusedError extends Error {}

/** Goes on where it was when a connection breaks, as these files are big. */
function download(
  url: string,
  size: number,
  onProgress: (bytes: number) => void,
): ReadableStream<Uint8Array<ArrayBuffer>> {
  let reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>> | undefined;
  let loaded = 0;
  /** What comes again when a server cannot begin in the middle. */
  let known = 0;
  let attempts = 0;
  const connect = async () => {
    const response = await fetch(url, {
      // It is kept elsewhere, and twice would take a lot of space.
      cache: "no-store",
      headers: loaded ? { Range: `bytes=${loaded}-` } : {},
    });
    const { ok, status, body } = response;
    if (!ok || !body) {
      const message = `The speech model could not load (${status}).`;
      const isBusy = status === 429 || status >= 500;
      throw isBusy ? new Error(message) : new RefusedError(message);
    }
    known = status === 206 ? 0 : loaded;
    return body.getReader();
  };
  return new ReadableStream({
    async pull(controller) {
      while (loaded < size)
        try {
          reader ??= await connect();
          const { done, value } = await reader.read();
          if (done || loaded - known + value.length > size)
            throw new Error("The speech model did not load as a whole.");
          const isNew = value.subarray(known);
          known -= value.length - isNew.length;
          if (!isNew.length) continue;
          loaded += isNew.length;
          attempts = 0;
          onProgress(loaded);
          controller.enqueue(isNew);
          break;
        } catch (error) {
          void reader?.cancel().catch(() => {});
          reader = undefined;
          const isHopeless =
            error instanceof RefusedError || (!loaded && isOffline());
          if (isHopeless || ++attempts >= MAX_ATTEMPTS) throw error;
          await new Promise((resolve) =>
            setTimeout(resolve, downloadPolicy.baseDelayMs * attempts),
          );
        }
      if (loaded === size) controller.close();
    },
    cancel: (reason) => reader?.cancel(reason),
  });
}

async function openStore(): Promise<Cache | undefined> {
  try {
    return await caches.open(MODEL_STORE);
  } catch {
    // Some private windows have no such place.
  }
}
async function hasSpace(bytes: number): Promise<boolean> {
  try {
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    return quota - usage > bytes;
  } catch {
    return true;
  }
}

type ModelFile = Pick<Response, "arrayBuffer" | "text">;
/** What a model consists of, all of it on this device. */
export type ModelFiles = {
  bytes: (path: string) => Promise<Uint8Array<ArrayBuffer>>;
  text: (path: string) => Promise<string>;
};
/** Brings what is not here yet of a model, and keeps it for the next time. */
export async function getModelFiles(
  model: SpeechModel,
  /** Gets how much of the model is here, while some of it comes. */
  onProgress: (bytes: number) => void,
): Promise<ModelFiles> {
  const sizes = Object.entries(model.files);
  const files = new Map<string, ModelFile>();
  const store = await openStore();
  let missing = 0;
  for (const [path, size] of sizes) {
    const kept = await store?.match(addressOf(model, path));
    if (kept) files.set(path, kept);
    else missing += size;
  }
  const isKept = !!store && (await hasSpace(missing));
  let before = 0;
  for (const [path, size] of sizes) {
    const start = before;
    before += size;
    if (!files.has(path)) {
      const url = addressOf(model, path);
      const come = () =>
        new Response(download(url, size, (bytes) => onProgress(start + bytes)));
      if (isKept)
        try {
          await store.put(url, come());
        } catch (error) {
          // There was less space than the browser had thought.
          if (!(error instanceof Error && error.name === "QuotaExceededError"))
            throw error;
        }
      files.set(
        path,
        (isKept && (await store.match(url))) || (await come().blob()),
      );
    }
  }
  const read = (path: string) => {
    const file = files.get(path);
    if (!file) throw new Error("The speech model is not complete.");
    // What has been read does not have to stay in memory.
    files.delete(path);
    return file;
  };
  return {
    bytes: async (path) => new Uint8Array(await read(path).arrayBuffer()),
    text: (path) => read(path).text(),
  };
}
