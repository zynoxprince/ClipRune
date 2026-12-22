import type { Clip, Project } from "./types";
import { safeName } from "./media";
import { postText } from "./social-post";
import { serializeClipSubtitles } from "./clip-subtitles";
import {
  BATCH_ARCHIVE_MAX_BYTES,
  BATCH_SIZE_MESSAGE,
  ExportSizeLimitError,
} from "./export-budget";
import {
  createStoredZip,
  storedZipSize,
  type ZipBlobEntry,
} from "./stored-zip";

export type ExportedClip = {
  clip: Clip;
  blob: Blob;
  extension: string;
  width?: number;
  height?: number;
};
export type PlannedExport = Omit<ExportedClip, "blob"> & { blob?: Blob };

/** A logo is a whole file in itself, and is seen in the videos anyway. */
const withoutPictures = (key: string, value: unknown) =>
  key === "logo" ? undefined : value;

/** Reserve all selected sidecars/metadata before rendering unfinished videos. */
export function prepareExportBundle(
  project: Project,
  results: PlannedExport[],
) {
  if (!results.length) throw new Error("No completed clips to download.");
  if (results.length > 10) throw new Error("Choose up to 10 clips per batch.");
  // Refuse an oversized existing aggregate before serializing more metadata.
  const videoBytes = results.reduce(
    (sum, result) => sum + (result.blob?.size ?? 0),
    0,
  );
  if (!Number.isSafeInteger(videoBytes) || videoBytes > BATCH_ARCHIVE_MAX_BYTES)
    throw new ExportSizeLimitError(BATCH_ARCHIVE_MAX_BYTES, BATCH_SIZE_MESSAGE);
  const metadata = {
    application: "ClipRune",
    version: 1,
    createdAt: new Date().toISOString(),
    project: project.name,
    aspect: project.aspect,
    captionStyle: project.captionStyle,
    clips: results.map((r) => ({
      ...r.clip,
      width: r.width,
      height: r.height,
      format: r.extension,
    })),
  };
  const entries: ZipBlobEntry[] = [
    {
      name: "manifest.json",
      blob: new Blob([JSON.stringify(metadata, withoutPictures, 2)]),
    },
  ];
  let bytes = storedZipSize(entries, BATCH_ARCHIVE_MAX_BYTES);
  for (let i = 0; i < results.length; i++) {
    const { clip, blob, extension } = results[i];
    if (extension !== "mp4" && extension !== "webm")
      throw new Error("Unsupported batch video format.");
    const name = `${String(i + 1).padStart(2, "0")} - ${safeName(clip.title)}`;
    entries.push({ name: `${name}.${extension}`, blob: blob ?? new Blob() });
    entries.push({
      name: `${name}.srt`,
      blob: new Blob([serializeClipSubtitles(project, clip)]),
    });
    if (clip.post)
      entries.push({
        name: `${name}.txt`,
        blob: new Blob([`${postText(clip.post)}\n`]),
      });
    // Stop before serializing later sidecars when their predecessors exhaust
    // the cap. Every payload, UTF-8 name, header and descriptor is counted.
    bytes = storedZipSize(entries, BATCH_ARCHIVE_MAX_BYTES);
  }
  return {
    entries,
    bytes,
    remainingVideoBytes: BATCH_ARCHIVE_MAX_BYTES - bytes,
  };
}

export async function bundleExports(
  project: Project,
  results: ExportedClip[],
  signal?: AbortSignal,
): Promise<Blob> {
  if (signal?.aborted)
    throw new DOMException("Download cancelled", "AbortError");
  const { entries } = prepareExportBundle(project, results);
  return createStoredZip(entries, BATCH_ARCHIVE_MAX_BYTES, signal);
}
