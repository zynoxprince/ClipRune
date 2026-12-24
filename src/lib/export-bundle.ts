import type { Aspect, Clip, Project } from "./types";
import { numberedName } from "./export-shapes";
import { postText } from "./social-post";
import {
  clipLanguages,
  fileLanguage,
  serializeClipSubtitles,
} from "./clip-subtitles";
import {
  BATCH_ARCHIVE_MAX_BYTES,
  BATCH_MAX_CLIPS,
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
  /** Tells several videos of one clip apart, and names them. */
  shape?: Aspect;
  blob: Blob;
  extension: string;
  width?: number;
  height?: number;
};
export type PlannedExport = Omit<ExportedClip, "blob"> & { blob?: Blob };

/** A logo is a whole file in itself, and is seen in the videos anyway. */
const withoutPictures = (key: string, value: unknown) =>
  key === "logo" ? undefined : value;

/** What goes with a clip: every shape has the same words at the same time. */
export function companions(
  project: Project,
  clip: Clip,
  name: string,
): ZipBlobEntry[] {
  const captions = serializeClipSubtitles(project, clip);
  // Those of the video first, and then each language that says something else.
  const others = clipLanguages(project, clip).flatMap((language) => {
    const text = serializeClipSubtitles(project, clip, false, language);
    const file = `${name}.${fileLanguage(project, language)}.srt`;
    return text === captions ? [] : [{ name: file, blob: new Blob([text]) }];
  });
  return [
    { name: `${name}.srt`, blob: new Blob([captions]) },
    ...others,
    ...(clip.post
      ? [
          {
            name: `${name}.txt`,
            blob: new Blob([`${postText(clip.post)}\n`]),
          },
        ]
      : []),
  ];
}

/** Reserve all selected sidecars/metadata before rendering unfinished videos. */
export function prepareExportBundle(
  project: Project,
  results: PlannedExport[],
) {
  if (!results.length) throw new Error("No completed clips to download.");
  const numbers = new Map<string, number>();
  for (const { clip } of results)
    if (!numbers.has(clip.id)) numbers.set(clip.id, numbers.size + 1);
  if (numbers.size > BATCH_MAX_CLIPS)
    throw new Error(`Choose up to ${BATCH_MAX_CLIPS} clips per batch.`);
  const nameOf = ({ clip, shape, extension }: PlannedExport) =>
    `${numberedName(numbers.get(clip.id)!, clip, shape)}.${extension}`;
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
      file: nameOf(r),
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
  const described = new Set<string>();
  for (const result of results) {
    const { clip, blob, extension } = result;
    if (extension !== "mp4" && extension !== "webm")
      throw new Error("Unsupported batch video format.");
    entries.push({ name: nameOf(result), blob: blob ?? new Blob() });
    if (!described.has(clip.id)) {
      described.add(clip.id);
      const name = numberedName(numbers.get(clip.id)!, clip);
      entries.push(...companions(project, clip, name));
    }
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
