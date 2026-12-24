import type { Aspect, CaptionLanguage, Clip, Project } from "./types";
import {
  clipIn,
  postIn,
  shownLanguage,
  translationsOf,
} from "./clip-languages";
import { chapterRows, chaptersIn, chaptersProblem } from "./chapters";
import { outputDuration } from "./cuts";
import { isExportFormat } from "./export-settings";
import { numberedName } from "./export-shapes";
import { postText } from "./post-copy";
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
  /** These tell several videos of one clip apart, and name them. */
  shape?: Aspect;
  language?: CaptionLanguage;
  blob: Blob;
  extension: string;
  width?: number;
  height?: number;
};
export type PlannedExport = Omit<ExportedClip, "blob"> & { blob?: Blob };

/** A logo is a whole file in itself, and is seen in the videos anyway. */
const withoutPictures = (key: string, value: unknown) =>
  key === "logo" ? undefined : value;

type Named = { name: string; text: string };
/** Its captions as they are seen, then each language that says something else. */
function subtitlesOf(project: Project, clip: Clip, name: string): Named[] {
  const seen = serializeClipSubtitles(project, clip);
  const others = clipLanguages(project, clip).map((language) => ({
    name: `${name}.${fileLanguage(project, language)}.srt`,
    text: serializeClipSubtitles(project, clip, false, language),
  }));
  return [
    { name: `${name}.srt`, text: seen },
    ...others.filter(({ text }) => text !== seen),
  ];
}
/** The same for what somebody can post with it. */
function postsOf(project: Project, clip: Clip, name: string): Named[] {
  const inFile = (name: string, language: CaptionLanguage) => {
    const { post } = clipIn(clip, language);
    return post ? [{ name: `${name}.txt`, text: `${postText(post)}\n` }] : [];
  };
  const shown = shownLanguage(project, clip) ?? "original";
  const others = [
    "original" as const,
    ...translationsOf(clip).map(([language]) => language),
  ].filter((language) => language !== shown && postIn(clip, language));
  return [
    ...inFile(name, shown),
    ...others.flatMap((language) =>
      inFile(`${name}.${fileLanguage(project, language)}`, language),
    ),
  ];
}
/** What makes chapters of a clip, below a video or a podcast. */
function chaptersOf(project: Project, clip: Clip, name: string): Named[] {
  const marks = chaptersIn(project, clip);
  // Nobody shows others, and they would only be in the way.
  return chaptersProblem(marks, outputDuration(clip), project)
    ? []
    : [{ name: `${name}.chapters.txt`, text: `${chapterRows(marks)}\n` }];
}
/** What goes with a clip: every shape has the same words at the same time. */
export function companions(
  project: Project,
  { clip, language }: Pick<ExportedClip, "clip" | "language">,
  name: string,
): ZipBlobEntry[] {
  // Files without a language in their name are about the clip as it was edited.
  const edited = language && project.clips.find(({ id }) => id === clip.id);
  return [subtitlesOf, postsOf, chaptersOf]
    .flatMap((files) => files(project, edited || clip, name))
    .map(({ name, text }) => ({ name, blob: new Blob([text]) }));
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
  const numberOf = ({ id }: Clip) => numbers.get(id)!;
  const nameOf = (video: PlannedExport) =>
    `${numberedName(numberOf(video.clip), project, video, video.shape)}.${video.extension}`;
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
      language: r.language && fileLanguage(project, r.language),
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
    if (!isExportFormat(extension))
      throw new Error("Unsupported batch file format.");
    entries.push({ name: nameOf(result), blob: blob ?? new Blob() });
    if (!described.has(clip.id)) {
      described.add(clip.id);
      const name = numberedName(numberOf(clip), project, { clip });
      entries.push(...companions(project, result, name));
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
