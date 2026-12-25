import { isOffline } from "./connection";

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
/** The first with a type names files that have only that. */
export const MEDIA_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  wmv: "video/x-ms-wmv",
  asf: "video/x-ms-asf",
  flv: "video/x-flv",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
  // Without "ts", which would offer the app to everybody who writes programs.
  mts: "video/mp2t",
  m2ts: "video/mp2t",
  ogv: "video/ogg",
  "3gp": "video/3gpp",
  mxf: "application/mxf",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  caf: "audio/x-caf",
  wma: "audio/x-ms-wma",
  amr: "audio/amr",
};
/** Other names that servers use for the same. */
const ALIASES: Record<string, string> = {
  "audio/mp3": "audio/mpeg",
  "audio/x-m4a": "audio/mp4",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-flac": "audio/flac",
  "audio/x-aiff": "audio/aiff",
  "video/x-m4v": "video/mp4",
  "video/avi": "video/x-msvideo",
};

function toUrl(input: string): URL {
  let text = input.trim();
  if (!text) throw new UrlImportError("Paste a link to a video or sound file.");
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
  return url;
}

/** The page site (for example "youtube.com") a link points at, if any. */
export function pageSiteOf(input: string): string | null {
  let url: URL;
  try {
    url = toUrl(input);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return PAGE_SITES.find((s) => host === s || host.endsWith(`.${s}`)) ?? null;
}

export function pageLinkMessage(site: string): string {
  return site === "youtube.com" || site === "youtu.be"
    ? "YouTube links are web pages, so browsers cannot download them. If this is your own video, open YouTube Studio, choose Content, then the video's menu, then Download, and drop the file here. To use a download service you run yourself, add its address in AI settings."
    : `${site} links are web pages, not video files, so browsers cannot download them. Save the video yourself and upload the file, or add a download service you run in AI settings.`;
}

export function parseVideoUrl(input: string): URL {
  const url = toUrl(input);
  const site = pageSiteOf(input);
  if (site) throw new UrlImportError(pageLinkMessage(site));
  return url;
}

/** A download service must be https, or plain http on this computer. */
export function parseServiceUrl(input: string): URL {
  const url = toUrl(input);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local)
    throw new UrlImportError(
      "A download service must use https, or http on this computer.",
    );
  if (url.search || url.hash)
    throw new UrlImportError(
      "Enter the service address without a query string; the link is added for you.",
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
  const known = ALIASES[type] ?? type;
  const extension =
    Object.entries(MEDIA_TYPES).find(([, mime]) => mime === known)?.[0] ??
    "mp4";
  if (!last)
    return `${known.startsWith("audio/") ? "recording" : "video"}.${extension}`;
  return /\.[a-z0-9]{2,5}$/i.test(last) ? last : `${last}.${extension}`;
}

function mimeFor(name: string, contentType: string): string {
  if (/^(video|audio)\//.test(contentType)) return contentType;
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return MEDIA_TYPES[extension] ?? "video/mp4";
}

type FetchOptions = {
  signal?: AbortSignal;
  onProgress?: (loaded: number, total?: number) => void;
  fetchImpl?: typeof fetch;
  maxBytes?: number;
};

/** Download a file from a direct link the host allows browsers to read. */
async function fetchVideoFile(
  url: URL,
  {
    signal,
    onProgress,
    fetchImpl = fetch,
    maxBytes = MAX_URL_IMPORT_BYTES,
  }: FetchOptions = {},
  /** A service may answer with JSON that points at the file. */
  followJson?: (body: unknown) => Promise<File>,
  /** A service address says nothing about the video's name. */
  nameFromPath = true,
): Promise<File> {
  const tooBig = () =>
    new UrlImportError(
      `That file is larger than ${Math.round(maxBytes / 1024 ** 3)} GB. Download it and upload it here instead.`,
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
      isOffline()
        ? "You are offline. Links can be imported once you are connected."
        : "Could not download that link. The host must allow downloads from other sites, which many do not. Download the file and upload it here instead.",
    );
  }
  if (!response.ok)
    throw new UrlImportError(
      `The server answered ${response.status}. Check that the link opens a video or sound file.`,
    );
  const contentType = response.headers.get("content-type") ?? "";
  if (followJson && /json/i.test(contentType))
    return followJson(await response.json().catch(() => null));
  if (/^text\/|html|json/i.test(contentType))
    throw new UrlImportError(
      "That link opens a web page, not a video or sound file. Use the direct file link (often ending in .mp4 or .mp3).",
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
  const disposition = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(
    response.headers.get("content-disposition") ?? "",
  )?.[1];
  const named = disposition
    ? decodeURIComponent(disposition)
    : nameFromPath
      ? undefined
      : "video";
  const name = fileNameFromUrl(
    named ? new URL(`https://x.invalid/${encodeURIComponent(named)}`) : url,
    contentType,
  );
  return new File(parts, name, {
    type: mimeFor(name, contentType.toLowerCase()),
  });
}

export type DownloadOptions = FetchOptions & {
  /** Address of a download service the user runs, for page links. */
  service?: string;
};

/**
 * Ask a download service the user runs for a page link's video. The service
 * receives `?url=<link>` and answers with the video itself or with JSON like
 * `{"url":"https://host/file.mp4"}`. ClipRune ships no downloader.
 */
export async function downloadViaService(
  service: string,
  link: string,
  options: FetchOptions = {},
): Promise<File> {
  const base = parseServiceUrl(service);
  const target = toUrl(link);
  const request = new URL(base.href);
  request.searchParams.set("url", target.href);
  return fetchVideoFile(
    request,
    options,
    async (body) => {
      const direct =
        body && typeof body === "object" && "url" in body
          ? (body as { url: unknown }).url
          : undefined;
      if (typeof direct !== "string")
        throw new UrlImportError(
          'The download service answered with JSON but no "url" field.',
        );
      // The file link must itself be a direct file, never another page.
      return fetchVideoFile(parseVideoUrl(direct), options);
    },
    false,
  );
}

export async function downloadVideo(
  input: string,
  { service, ...options }: DownloadOptions = {},
): Promise<File> {
  const site = pageSiteOf(input);
  if (site) {
    if (!service?.trim()) throw new UrlImportError(pageLinkMessage(site));
    return downloadViaService(service, input, options);
  }
  return fetchVideoFile(parseVideoUrl(input), options);
}
