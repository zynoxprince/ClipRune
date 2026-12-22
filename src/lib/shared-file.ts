/** Where the installed studio gets what other apps share with it. */
export const SHARE_ADDRESS = "/share";
/** Where the studio opens after that. */
export const SHARED_ADDRESS = "/?shared";

const STORE = "cliprune-shared";
const PLACE = "/shared-file";
const NAME = "X-File-Name";

/**
 * Puts a shared file away for the studio, which opens next. The service worker
 * does this, so the file never leaves the device.
 */
export async function receiveShared(request: Request): Promise<Response> {
  try {
    const file = (await request.formData()).get("file");
    if (file instanceof File) {
      const store = await caches.open(STORE);
      const headers = {
        "Content-Type": file.type,
        [NAME]: encodeURIComponent(file.name),
      };
      await store.put(PLACE, new Response(file, { headers }));
    }
  } catch {
    // The studio says so when there is nothing for it.
  }
  return new Response(null, {
    status: 303,
    headers: { Location: SHARED_ADDRESS },
  });
}

/** Takes out what was put away, if anything was. */
export async function takeShared(): Promise<File | undefined> {
  const found = await (await caches.open(STORE)).match(PLACE);
  if (!found) return;
  const content = await found.blob();
  await caches.delete(STORE);
  const name = decodeURIComponent(found.headers.get(NAME) ?? "");
  return new File([content], name || "Shared file", { type: content.type });
}
