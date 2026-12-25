import { projectForClip } from "./appearance";
import { loadBackground, needsCutouts } from "./behind-people";
import { followBrollImages } from "./broll-store";
import { loadFonts, neededFonts } from "./caption-fonts";
import { cutawaysIn } from "./cutaways";
import type { Clip, Project } from "./types";
import type { ExactFilms } from "./exact-films";
import { drawFrame } from "./render";
import { speedOf } from "./cuts";
import { loadLogo } from "./logo";
import { splicedFrameTimes, type KeptParts } from "./splice";
import { loadArtwork } from "./artwork";
import { partsOf, withoutSource } from "./export-parts";
import { hearSound, prepareSound } from "./prepare-sound";
import { inSteps } from "./progress";
import { FINDING_PEOPLE } from "./export-stages";
import type { WebCodecsExportOptions } from "./export-webcodecs";
import {
  exportSize,
  FRAME_RATE,
  isSoundFormat,
  maxExportSeconds,
  videoBitrate,
  type ExportFormat,
  type ExportResolution,
  type ExportEngine,
  type VideoFormat,
} from "./export-settings";
import { boundedExportBytes, CAPTURE_MAX_OUTPUT_BYTES } from "./export-budget";
type ExportedClip = {
  blob: Blob;
  extension: string;
  /** Absent for a file without a picture. */
  width?: number;
  height?: number;
};
type ExportTask = [
  project: Project,
  clip: Clip,
  sourceUrl: string | undefined,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  format?: ExportFormat,
  onStage?: (stage: string) => void,
  resolution?: ExportResolution,
  sourceBlob?: Blob,
  engine?: ExportEngine,
  options?: { maxOutputBytes?: number },
];
/**
 * The videos among the cutaways of a clip, to be read picture by picture.
 * Returns null where this browser cannot do that with one of them.
 */
async function openFilms(
  project: Project,
  clip: Clip,
  parts: KeptParts,
  signal: AbortSignal,
): Promise<ExactFilms | null | undefined> {
  const items = cutawaysIn(project.broll, clip);
  if (!items.some(({ film }) => film)) return;
  const { openExactFilms } = await import("./exact-films");
  const times = splicedFrameTimes(parts, FRAME_RATE / speedOf(clip));
  return openExactFilms({ projectId: project.id, items, clip, times, signal });
}
/** One clip as a finished file, with or without a picture. */
export async function exportClip(
  ...[
    project,
    clip,
    sourceUrl,
    onProgress,
    signal,
    format = "mp4",
    onStage,
    resolution = 720,
    sourceBlob,
    engine = "auto",
    options = {},
  ]: ExportTask
): Promise<ExportedClip> {
  const task = {
    ...{ project, clip, signal, sourceBlob, onStage },
    onProgress: inSteps(onProgress),
  };
  if (isSoundFormat(format)) {
    const { exportSound } = await import("./export-sound");
    signal.throwIfAborted();
    return exportSound({ ...task, ...options, format });
  }
  const pictures = followBrollImages(project.id);
  try {
    return await renderClip({
      ...task,
      format,
      sourceUrl,
      resolution,
      engine,
      options,
      pictures,
    });
  } finally {
    pictures.release();
  }
}
async function renderClip({
  project: baseProject,
  clip,
  sourceUrl,
  sourceBlob,
  format,
  resolution,
  engine,
  options,
  pictures,
  signal,
  onProgress,
  onStage,
}: {
  project: Project;
  clip: Clip;
  sourceUrl?: string;
  sourceBlob?: Blob;
  format: VideoFormat;
  resolution: ExportResolution;
  engine: ExportEngine;
  options: { maxOutputBytes?: number };
  pictures: ReturnType<typeof followBrollImages>;
  signal: AbortSignal;
  onProgress: (n: number) => void;
  onStage?: (stage: string) => void;
}): Promise<ExportedClip> {
  const styled = projectForClip(baseProject, clip);
  signal.throwIfAborted();
  const captureLimit = boundedExportBytes(
    options.maxOutputBytes,
    CAPTURE_MAX_OUTPUT_BYTES,
  );
  const { parts: kept, seconds } = partsOf(styled, clip);
  if (seconds > maxExportSeconds(resolution))
    throw new Error(
      `A video can be up to ${maxExportSeconds(resolution) / 60} minutes long at ${resolution}p. Shorten this clip.`,
    );
  if (!sourceUrl && !styled.demo) throw withoutSource(styled);
  const { width, height } = exportSize(styled.aspect, resolution);
  // A canvas never waits, so have the caption face and pictures ready first.
  await loadFonts(neededFonts(styled, clip));
  await Promise.all([
    loadLogo(styled.logo),
    loadArtwork(styled),
    loadBackground(styled),
  ]);
  signal.throwIfAborted();
  const project = await hearSound(styled, clip, sourceBlob, signal, onStage);
  const sound = await prepareSound(project, clip, sourceBlob, signal, onStage);
  const cutaways = cutawaysIn(project.broll, clip);
  if (engine === "auto" && sourceBlob && !project.demo) {
    const { exportWithWebCodecs } = await import("./export-webcodecs");
    signal.throwIfAborted();
    const films = await openFilms(project, clip, kept, signal);
    const still = cutaways.filter(({ film }) => !film);
    const findPeople: WebCodecsExportOptions["findPeople"] = async (
      found,
      times,
      signal,
    ) => {
      onStage?.(FINDING_PEOPLE);
      const { cutPictures } = await import("./cut-pictures");
      return cutPictures(found, times, { project, clip, signal });
    };
    try {
      const result =
        films !== null &&
        (await exportWithWebCodecs({
          sourceBlob,
          sourceDuration: project.duration,
          start: kept[0][0],
          end: kept[kept.length - 1][1],
          parts: kept,
          speed: speedOf(clip),
          sound,
          audioOnly: project.audioOnly,
          width,
          height,
          format,
          videoBitrate: videoBitrate(resolution),
          signal,
          maxOutputBytes: options.maxOutputBytes,
          onProgress,
          onStage,
          findPeople: needsCutouts(project, clip) ? findPeople : undefined,
          prepareFrame: async (time) => {
            await films?.at(time);
            await pictures.at(still, time);
          },
          renderFrame: (
            context,
            source,
            sourceTime,
            frameWidth,
            frameHeight,
            pictureTime,
            cutout,
          ) =>
            drawFrame(
              context,
              source,
              project,
              sourceTime,
              frameWidth,
              frameHeight,
              clip,
              { pictureTime, films: films?.picture, cutout },
            ),
        }));
      signal.throwIfAborted();
      if (result) return result;
    } finally {
      await films?.close();
    }
    onStage?.("Using compatibility recording");
  }
  const { recordClip } = await import("./record-clip");
  const blob = await recordClip({
    project,
    clip,
    sourceUrl,
    sound,
    width,
    height,
    format,
    resolution,
    maxBytes: captureLimit,
    prepareFrame: (time) => pictures.at(cutaways, time),
    onProgress,
    onStage,
    signal,
  });
  return { blob, extension: format, width, height };
}
