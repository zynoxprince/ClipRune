/** Direct links stay in memory while downloading; keep that bounded. */
export const MAX_URL_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;

export class UrlImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UrlImportError";
  }
}

/** Sites whose links are web pages, not files. We cannot (and should not) rip them. */
const PAGE_SITES = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "fb.watch",
  "twitter.com",
  "x.com",
  "twitch.tv",
  "dailymotion.com",
  "reddit.com",
  "loom.com",
];
const VIDEO_EXTENSIONS: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

export function parseVideoUrl(input: string): URL {
  let text = input.trim();
  if (!text) throw new UrlImportError("Paste a link to a video file.");
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new UrlImportError("That does not look like a web link.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    throw new UrlImportError("Only http and https links can be imported.");
  if (url.username || url.password)
    throw new UrlImportError("Remove the username and password from the link.");
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const site = PAGE_SITES.find((s) => host === s || host.endsWith(`.${s}`));
  if (site)
    throw new UrlImportError(
      `${site} links are web pages, not video files, and browsers cannot download them directly. Save the video from the site yourself, then upload the file here.`,
    );
  return url;
}

export function fileNameFromUrl(url: URL, contentType?: string | null): string {
  const last = decodeURIComponent(
    url.pathname.split("/").filter(Boolean).pop() ?? "",
  )
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .slice(0, 120);
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  const extension =
    Object.entries(VIDEO_EXTENSIONS).find(([, mime]) => mime === type)?.[0] ??
    "mp4";
  if (!last) return `video.${extension}`;
  return /\.[a-z0-9]{2,5}$/i.test(last) ? last : `${last}.${extension}`;
}

function mimeFor(name: string, contentType: string): string {
  if (contentType.startsWith("video/")) return contentType;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_EXTENSIONS[extension] ?? "video/mp4";
}

/** Download a video from a direct link the host allows browsers to read. */
export async function downloadVideo(
  input: string,
  {
    signal,
    onProgress,
    fetchImpl = fetch,
    maxBytes = MAX_URL_IMPORT_BYTES,
  }: {
    signal?: AbortSignal;
    onProgress?: (loaded: number, total?: number) => void;
    fetchImpl?: typeof fetch;
    maxBytes?: number;
  } = {},
): Promise<File> {
  const url = parseVideoUrl(input);
  const tooBig = () =>
    new UrlImportError(
      `That video is larger than ${Math.round(maxBytes / 1024 ** 3)} GB. Download it and upload the file instead.`,
    );
  let response: Response;
  try {
    response = await fetchImpl(url.href, {
      signal,
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    signal?.throwIfAborted();
    void error;
    throw new UrlImportError(
      "Could not download that link. The host must allow downloads from other sites, which many do not. Download the file and upload it here instead.",
    );
  }
  if (!response.ok)
    throw new UrlImportError(
      `The server answered ${response.status}. Check that the link opens a video file.`,
    );
  const contentType = response.headers.get("content-type") ?? "";
  if (/^text\/|html|json/i.test(contentType))
    throw new UrlImportError(
      "That link opens a web page, not a video file. Use the direct file link (often ending in .mp4).",
    );
  const declared = Number(response.headers.get("content-length"));
  const total =
    Number.isFinite(declared) && declared > 0 ? declared : undefined;
  if (total && total > maxBytes) throw tooBig();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  if (response.body) {
    const reader = response.body.getReader();
    try {
      for (;;) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        if (loaded > maxBytes) throw tooBig();
        parts.push(value as Uint8Array<ArrayBuffer>);
        onProgress?.(loaded, total);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    }
  } else {
    const blob = await response.blob();
    if (blob.size > maxBytes) throw tooBig();
    parts.push(new Uint8Array(await blob.arrayBuffer()));
    loaded = blob.size;
    onProgress?.(loaded, total);
  }
  if (!loaded) throw new UrlImportError("That link returned an empty file.");
  const name = fileNameFromUrl(url, contentType);
  return new File(parts, name, {
    type: mimeFor(name, contentType.toLowerCase()),
  });
}
