/** Where the installed studio gets what other apps share with it. */
export const SHARE_ADDRESS = "/share";
/** Where the studio opens after that. */
export const SHARED_ADDRESS = "/?shared";

const STORE = "cliprune-shared";
const NAME = "X-File-Name";
/** The first one has been there since there was only one. */
const placeOf = (index: number) => `/shared-file${index ? `-${index}` : ""}`;

/**
 * Puts shared files away for the studio, which opens next. The service worker
 * does this, so they never leave the device.
 */
export async function receiveShared(request: Request): Promise<Response> {
  try {
    const files = (await request.formData())
      .getAll("file")
      .filter((entry) => entry instanceof File);
    // What nobody has picked up makes room for them.
    if (files.length) await caches.delete(STORE);
    const store = await caches.open(STORE);
    for (const [index, file] of files.entries()) {
      const headers = {
        "Content-Type": file.type,
        [NAME]: encodeURIComponent(file.name),
      };
      await store.put(placeOf(index), new Response(file, { headers }));
    }
  } catch {
    // The studio says so when there is nothing for it. Only some of them would
    // look like all.
    await caches.delete(STORE).catch(() => undefined);
  }
  return new Response(null, {
    status: 303,
    headers: { Location: SHARED_ADDRESS },
  });
}

/** Takes out what was put away, if anything was. */
export async function takeShared(): Promise<File[]> {
  const store = await caches.open(STORE);
  const files: File[] = [];
  let found;
  while ((found = await store.match(placeOf(files.length)))) {
    const content = await found.blob();
    const name = decodeURIComponent(found.headers.get(NAME) ?? "");
    files.push(
      new File([content], name || "Shared file", { type: content.type }),
    );
  }
  await caches.delete(STORE);
  return files;
}
