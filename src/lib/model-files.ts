import { isOffline, missingTool } from "./connection";
import type { SpeechModel } from "./speech-models";

/** Where Transformers.js keeps what it has downloaded, and so does this. */
export const MODEL_STORE = "transformers-cache";

/** Only the files of one snapshot are ever used. */
export const addressOf = (
  { repository, revision }: SpeechModel,
  path: string,
): string => `https://huggingface.co/${repository}/resolve/${revision}/${path}`;

/**
 * Seconds to wait before trying again, as long as nothing comes in between.
 * They are five minutes in all: enough for a computer to find its network
 * again, or for a server that wants to be left alone for a while.
 */
const WAITS = [1, 2, 4, 8, 15, 30, 30, 30, 30, 30, 30, 30, 30, 30];
/** Half a minute is enough to see that a server cannot be reached at all. */
const FIRST_WAITS = 5;
/** How long such a second takes; tests shrink it. */
export const downloadPolicy = { secondMs: 1000 };
/** There is no use in asking for it again. */
class RefusedError extends Error {}
/** What people can do about it. Browsers only speak of a network error. */
const explain = (error: unknown) =>
  error instanceof TypeError
    ? new Error(missingTool("This speech model"), { cause: error })
    : error;

/** How much is here, and whether it is waiting for more right now. */
type OnProgress = (bytes: number, isInterrupted?: boolean) => void;
/** Goes on where it was when a connection breaks, as these files are big. */
function download(
  url: string,
  size: number,
  /** Something else has come from there before. */
  isReachable: boolean,
  onProgress: OnProgress,
  /** Whoever reads the stream may only get to know that it has broken off. */
  onFailure: (reason: unknown) => void,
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
      const isBusy = status === 429 || status >= 500;
      throw isBusy
        ? new Error(
            `The server with the speech models is busy (${status}). Try again in a few minutes.`,
          )
        : new RefusedError(`The speech model could not load (${status}).`);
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
            error instanceof RefusedError ||
            (!loaded && isOffline()) ||
            (!loaded && !isReachable && attempts >= FIRST_WAITS);
          const wait = isHopeless ? undefined : WAITS[attempts++];
          if (wait === undefined) {
            const reason = explain(error);
            onFailure(reason);
            throw reason;
          }
          // Most connections are back before anybody could read about it.
          if (attempts > 1) onProgress(loaded, true);
          await new Promise((resolve) =>
            setTimeout(resolve, wait * downloadPolicy.secondMs),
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
  onProgress: OnProgress,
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
      let failure: unknown;
      const come = () =>
        new Response(
          download(
            url,
            size,
            start > 0,
            (bytes, ...rest) => onProgress(start + bytes, ...rest),
            (reason) => (failure = reason),
          ),
        );
      try {
        if (isKept) await store.put(url, come());
      } catch (error) {
        // There was less space than the browser had thought.
        const isFull =
          error instanceof Error && error.name === "QuotaExceededError";
        if (failure || !isFull) throw failure ?? error;
      }
      const kept = isKept ? await store.match(url) : undefined;
      files.set(
        path,
        kept ??
          (await come()
            .blob()
            .catch((error) => {
              throw failure ?? error;
            })),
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
