import {
  allFiles,
  appFiles,
  FRESH,
  keptVersion,
  keyOf,
  OFFLINE_LIST,
  openStore,
  PAGE,
  removeStore,
  type OfflineFile,
  type OfflineFiles,
  type OfflineTool,
} from "./offline-store";

/** Why the studio cannot be kept on this device, if it cannot. */
export function offlineProblem(): string | undefined {
  if (process.env.NODE_ENV !== "production")
    return "This is a development server, which is needed all the time. Build ClipRune to use it offline.";
  if (!isSecureContext)
    return "Browsers keep a studio only from a secure address: https, or localhost on this computer.";
  if (!navigator.serviceWorker || !navigator.locks)
    return "This browser cannot keep the studio. Some of them never do in private windows.";
}

/** Keeps this studio on the device, so that it opens without a connection. */
export async function keepStudio(): Promise<void> {
  if (process.env.NODE_ENV !== "production") return forgetStudio();
  if (offlineProblem()) return;
  const worker = await navigator.serviceWorker.register(
    new URL("../workers/service-worker.ts", import.meta.url),
    { scope: "/", updateViaCache: "none" },
  );
  // Tests can block these workers. There is nothing to fill the store for then.
  if (!worker) return;
  // Several tabs would only do the same work several times.
  await navigator.locks.request(
    "cliprune-offline",
    { ifAvailable: true },
    (free) => (free ? refreshCopy() : undefined),
  );
}

/** A build that was at this address before must not answer for developers. */
async function forgetStudio() {
  const { serviceWorker } = navigator;
  const workers = (await serviceWorker?.getRegistrations()) ?? [];
  if (!workers.length) return;
  await Promise.all(workers.map((worker) => worker.unregister()));
  await removeStore();
}

/** Makes what is kept the version that this address has now. */
export async function refreshCopy(signal?: AbortSignal): Promise<void> {
  const response = await fetch(OFFLINE_LIST, { cache: "no-store", signal });
  if (!response.ok) throw new Error("This build lists no files to keep.");
  const next: OfflineFiles = await response.json();
  const store = await openStore();
  const last = await keptVersion(store);
  const kept = await keysIn(store);
  const missing = appFiles(next).filter((file) => !kept.has(keyOf(file)));
  for (const file of missing)
    await store.put(keyOf(file), await download(file, next, signal));
  if (last?.version === next.version) return;
  // Everything is here, so this version takes the place of the last one.
  await store.put(OFFLINE_LIST, Response.json(next));
  // Another tab may still have that one open, and ask for more of its files.
  const needed = new Set([
    OFFLINE_LIST,
    ...[...allFiles(next), ...(last?.app ?? [])].map(keyOf),
  ]);
  for (const key of kept) if (!needed.has(key)) await store.delete(key);
}

const keysIn = async (store: Cache) =>
  new Set(
    (await store.keys()).map(({ url }) => {
      const { pathname, search } = new URL(url);
      return pathname + search;
    }),
  );

async function download(
  file: OfflineFile,
  version: OfflineFiles,
  signal?: AbortSignal,
): Promise<Response> {
  const response = await fetch(file.url, {
    cache: "no-cache",
    headers: { [FRESH]: "1" },
    signal,
  });
  // A page that leads somewhere else, like a login, cannot be opened later.
  if (response.status !== 200 || response.redirected)
    throw new Error(`The server did not send ${file.url}.`);
  if (file.url === PAGE) {
    // It may have changed since the list came.
    const parts = (await response.clone().text()).match(PARTS) ?? [];
    const known = new Set(version.app.map(({ url }) => url));
    if (parts.some((url) => !known.has(url)))
      throw new Error("The studio is being updated. Try again in a minute.");
  }
  return response;
}
/** What the page loads right away. */
const PARTS = /\/_next\/static\/[\w./~-]+\.(?:js|css)/g;

/** Bytes of a tool that are on this device, and those that are not. */
export type ToolState = { kept: number; missing: number };

/** What works without a connection, once the studio itself does. */
export async function offlineTools(): Promise<
  Record<OfflineTool, ToolState> | undefined
> {
  const store = await openStore();
  const version = await keptVersion(store);
  if (!version) return;
  const kept = await keysIn(store);
  const stateOf = (tool: OfflineTool): ToolState => {
    const state = { kept: 0, missing: 0 };
    for (const file of version.tools[tool])
      state[kept.has(keyOf(file)) ? "kept" : "missing"] += file.bytes;
    return state;
  };
  return {
    mp4: stateOf("mp4"),
    faces: stateOf("faces"),
    speech: stateOf("speech"),
  };
}

/** Brings the files of tools before they are used for the first time. */
export async function keepTools(
  tools: readonly OfflineTool[],
  {
    signal,
    onProgress,
  }: { signal: AbortSignal; onProgress: (bytes: number) => void },
): Promise<void> {
  const store = await openStore();
  const version = await keptVersion(store);
  if (!version) throw new Error("The studio itself is not kept here yet.");
  const kept = await keysIn(store);
  let done = 0;
  for (const file of tools.flatMap((tool) => version.tools[tool])) {
    if (kept.has(keyOf(file))) continue;
    const { body, headers } = await download(file, version, signal);
    const counted = body!.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          onProgress((done += chunk.length));
          controller.enqueue(chunk);
        },
      }),
    );
    await store.put(keyOf(file), new Response(counted, { headers }));
  }
}
/** Makes room. What is used again comes back. */
export async function removeTools(): Promise<void> {
  const store = await openStore();
  const version = await keptVersion(store);
  for (const file of Object.values(version?.tools ?? {}).flat())
    await store.delete(keyOf(file));
}
