/**
 * The studio's own files, kept on the device so that it opens and works without
 * a connection. The page fills this store, and the service worker answers from
 * it. Files are kept by what is in them, so a new version only has to bring
 * what has changed, and nothing of it is used before all of it is there.
 */
export type OfflineFile = {
  /** Where the app has it. */
  url: string;
  bytes: number;
  /** Another one for every other content. */
  hash: string;
};
/** Big files that only some tools need: they come with the first use. */
export const OFFLINE_TOOLS = ["mp4", "faces", "speech"] as const;
export type OfflineTool = (typeof OFFLINE_TOOLS)[number];

/** What `scripts/list-offline-files.mjs` writes down for every build. */
export type OfflineFiles = {
  version: string;
  /** What the studio needs to open. */
  app: OfflineFile[];
  tools: Record<OfflineTool, OfflineFile[]>;
};

export const APP_NAME = "ClipRune";
/** The only page there is. */
export const PAGE = "/";
export const OFFLINE_LIST = "/offline-files.json";
const STORE = "cliprune-offline";
/** Requests that have to reach the server say so with this header. */
export const FRESH = "X-ClipRune-Fresh";

export const openStore = () => caches.open(STORE);
export const removeStore = () => caches.delete(STORE);

/** What a file is kept as. */
export const keyOf = ({ url, hash }: Pick<OfflineFile, "url" | "hash">) =>
  `${url}?${hash}`;
/** Its address never changes, so it is as old as the version it is from. */
const pageOf = ({ version }: OfflineFiles): OfflineFile => ({
  url: PAGE,
  bytes: 0,
  hash: version,
});
export const appFiles = (files: OfflineFiles): OfflineFile[] => [
  pageOf(files),
  ...files.app,
];
export const allFiles = (files: OfflineFiles): OfflineFile[] => [
  ...appFiles(files),
  ...OFFLINE_TOOLS.flatMap((tool) => files.tools[tool]),
];

/** The version that is completely here, if there is one. */
export async function keptVersion(
  store: Cache,
): Promise<OfflineFiles | undefined> {
  const list = await store.match(OFFLINE_LIST);
  return list?.json();
}
