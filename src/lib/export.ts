import { projectForClip } from "./appearance";
import { wantsPauses } from "./bleep-times";
import { followBrollImages } from "./broll-store";
import { loadFonts, neededFonts } from "./caption-fonts";
import { cutawaysIn } from "./cutaways";
import type { Clip, Project } from "./types";
import type { ExactFilms } from "./exact-films";
import { drawFrame } from "./render";
import { keptRanges, outputDuration, speedOf } from "./cuts";
import { loadLogo } from "./logo";
import { needsLoudness, soundMix } from "./sound-mix";
import type { StagedMix } from "./sound-stage";
import { splicedFrameTimes, type KeptParts } from "./splice";
import { loadArtwork } from "./artwork";
import { lacksLevels } from "./wave-settings";
import {
  exportSize,
  FRAME_RATE,
  maxExportSeconds,
  videoBitrate,
  type ExportResolution,
  type ExportEngine,
} from "./export-settings";
import { boundedExportBytes, CAPTURE_MAX_OUTPUT_BYTES } from "./export-budget";
/** The project with everything known about its sound that this clip needs. */
async function hearSound(
  project: Project,
  clip: Clip,
  source: Blob | undefined,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<Project> {
  const { evenLoudness, waveform, duration } = project;
  const wave = lacksLevels(project);
  // Music needs to know the voice's level as well, but can do without.
  const level = wave || (!waveform?.loudness && needsLoudness(project, clip));
  if (!source || !(level || wantsPauses(project, clip))) return project;
  onStage?.(
    project.audioOnly
      ? "Listening to this recording"
      : level
        ? "Listening to how loud this video is"
        : "Listening for pauses in this video",
  );
  const [{ listen }, { NoAudioError }] = await Promise.all([
    import("./listen"),
    import("./no-audio-error"),
  ]);
  const heard = await listen(source, { duration, signal }).catch(
    (error: unknown) => {
      // There is nothing to measure or to see in a video without sound.
      if (error instanceof NoAudioError) return null;
    },
  );
  signal.throwIfAborted();
  if (heard === null) return project;
  if (evenLoudness && !heard?.loudness)
    throw new Error(
      "The loudness of this video could not be measured. Turn off “Even out loudness” under Sound to export it as recorded.",
    );
  if (wave && !heard?.levels)
    throw new Error(
      "This sound could not be measured, so its wave cannot move. Turn off “Sound wave” under Effects to export without it.",
    );
  return heard ? { ...project, waveform: heard } : project;
}
/** How the finished clip has to sound, with all that takes loaded. */
async function prepareSound(
  project: Project,
  clip: Clip,
  source: Blob | undefined,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<StagedMix | undefined> {
  const mix = soundMix(project, clip);
  if (!mix) return undefined;
  const sound: StagedMix = { mix };
  if (mix.noise && source) {
    const { noiseOfClip } = await import("./clip-noise");
    const { duration } = project;
    sound.noise = await noiseOfClip(source, clip, { duration, signal });
  }
  if (mix.music) {
    onStage?.("Loading your music");
    const { loadMusic } = await import("./music-store");
    sound.music = await loadMusic(mix.music.choice);
    signal.throwIfAborted();
  }
  if (mix.sounds) {
    const { loadSounds } = await import("./sound-library");
    const source = { projectId: project.id, signal };
    sound.sounds = await loadSounds(mix.sounds.list, source);
    signal.throwIfAborted();
  }
  return sound;
}
type ExportedClip = {
  blob: Blob;
  extension: string;
  width: number;
  height: number;
};
type ExportTask = [
  project: Project,
  clip: Clip,
  sourceUrl: string | undefined,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  format?: "mp4" | "webm",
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
/** One clip as a finished video file. */
export async function exportClip(...task: ExportTask): Promise<ExportedClip> {
  const [project] = task;
  const pictures = followBrollImages(project.id);
  try {
    return await renderClip(pictures, ...task);
  } finally {
    pictures.release();
  }
}
async function renderClip(
  pictures: ReturnType<typeof followBrollImages>,
  ...[
    baseProject,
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
  const styled = projectForClip(baseProject, clip);
  signal.throwIfAborted();
  const captureLimit = boundedExportBytes(
    options.maxOutputBytes,
    CAPTURE_MAX_OUTPUT_BYTES,
  );
  if (
    !Number.isFinite(clip.start) ||
    !Number.isFinite(clip.end) ||
    clip.start < 0 ||
    clip.end <= clip.start ||
    clip.end > styled.duration + 0.1
  )
    throw new Error("Choose a valid clip range before exporting.");
  const kept = keptRanges(clip);
  const outDuration = outputDuration(clip);
  if (!kept.length || outDuration < 0.2)
    throw new Error("These cuts remove the whole clip. Restore some footage.");
  if (outDuration > maxExportSeconds(resolution))
    throw new Error(
      `A video can be up to ${maxExportSeconds(resolution) / 60} minutes long at ${resolution}p. Shorten this clip.`,
    );
  if (!sourceUrl && !styled.demo)
    throw new Error(
      styled.audioOnly
        ? "Reattach the recording before exporting."
        : "Reattach the source video before exporting.",
    );
  const { width, height } = exportSize(styled.aspect, resolution);
  // A canvas never waits, so have the caption face and pictures ready first.
  await loadFonts(neededFonts(styled, clip));
  await Promise.all([loadLogo(styled.logo), loadArtwork(styled)]);
  signal.throwIfAborted();
  const project = await hearSound(styled, clip, sourceBlob, signal, onStage);
  const sound = await prepareSound(project, clip, sourceBlob, signal, onStage);
  const cutaways = cutawaysIn(project.broll, clip);
  if (engine === "auto" && sourceBlob && !project.demo) {
    const { exportWithWebCodecs } = await import("./export-webcodecs");
    signal.throwIfAborted();
    const films = await openFilms(project, clip, kept, signal);
    const still = cutaways.filter(({ film }) => !film);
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
          ) =>
            drawFrame(
              context,
              source,
              project,
              sourceTime,
              frameWidth,
              frameHeight,
              clip,
              { pictureTime, films: films?.picture },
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
