import {
  allFiles,
  APP_NAME,
  keptVersion,
  keyOf,
  openStore,
  PAGE,
} from "./offline-store";

/** How long a server that is there may take, in milliseconds. */
const PATIENCE = 4_000;

async function kept(url: string) {
  const store = await openStore();
  const version = await keptVersion(store);
  const file = version && allFiles(version).find((file) => file.url === url);
  const found = file
    ? await store.match(keyOf(file))
    : // A tab can still have the version before this one open.
      version && (await store.match(url, { ignoreSearch: true }));
  return {
    file,
    // What is found has an address of its own, and workers would take theirs
    // from it. A new response has the one that was asked for, with its `#`.
    response: found && new Response(found.body, { headers: found.headers }),
    keep: async (response: Response) => {
      if (file) await store.put(keyOf(file), response);
    },
  };
}

/**
 * The page as the server has it now, so that nobody works with an old studio.
 * The one on this device is for when there is no answer.
 */
export async function answerPage(request: Request): Promise<Response> {
  const { response: copy } = await kept(PAGE);
  if (!copy) return fetch(request);
  return Promise.race([
    fetch(request).then(
      (response) => (response.status < 500 ? response : copy),
      () => copy,
    ),
    new Promise<Response>((resolve) =>
      setTimeout(() => resolve(copy), PATIENCE),
    ),
  ]);
}

/** A file of the studio. Those of its tools are kept from their first use on. */
export async function answerFile(
  request: Request,
  whenDone: (work: Promise<unknown>) => void,
): Promise<Response> {
  const { file, response, keep } = await kept(new URL(request.url).pathname);
  if (response) return response;
  const fresh = await fetch(request);
  if (file && fresh.status === 200)
    // It is only slower the next time if there is no room for it.
    whenDone(keep(fresh.clone()).catch(() => {}));
  return fresh;
}

/**
 * Whether this page is the studio. Developers often have one app after another
 * at the same address, and none of them should get files of the last one.
 */
export const isStudio = async (page: Response): Promise<boolean> =>
  !page.ok || (await page.text()).includes(`content="${APP_NAME}"`);
