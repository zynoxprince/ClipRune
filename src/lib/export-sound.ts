import { projectForClip } from "./appearance";
import { readerOf, type AudioReader } from "./audio-reader";
import { dataUrlToBlob } from "./broll";
import { chaptersIn } from "./chapters";
import { speedOf } from "./cuts";
import { boundedExportBytes, SOUND_MAX_OUTPUT_BYTES } from "./export-budget";
import { partsOf, withoutSource } from "./export-parts";
import type { SoundFormat } from "./export-settings";
import { finishedSound, MIX_RATE } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import { openSound, SoundUnsupportedError } from "./open-sound";
import { hearSound, prepareSound } from "./prepare-sound";
import { writeSound } from "./sound-file";
import { fitsInMemory } from "./speech-limits";
import type { SoundTags } from "./transcode";
import type { Clip, Project } from "./types";

/**
 * A clip as a file with nothing but its sound: everything that is heard in its
 * video, without cuts, and as long as somebody likes.
 */
export async function exportSound({
  project: base,
  clip,
  sourceBlob: source,
  format,
  signal,
  maxOutputBytes,
  onProgress,
  onStage = () => {},
}: {
  project: Project;
  clip: Clip;
  /** Absent for the sample, which has no sound of its own. */
  sourceBlob?: Blob;
  format: SoundFormat;
  signal: AbortSignal;
  maxOutputBytes?: number;
  /** From 0 to 1. */
  onProgress: (share: number) => void;
  onStage?: (stage: string) => void;
}): Promise<{ blob: Blob; extension: SoundFormat }> {
  const maxBytes = boundedExportBytes(maxOutputBytes, SOUND_MAX_OUTPUT_BYTES);
  // Nobody sees a wave that would have to move.
  const styled = { ...projectForClip(base, clip), waveStyle: "none" as const };
  const { parts, seconds } = partsOf(styled, clip);
  if (!source && !styled.demo) throw withoutSource(styled);
  const project = await hearSound(styled, clip, source, signal, onStage);
  const mix = await prepareSound(project, clip, source, signal, onStage);
  const { duration } = project;
  const recorded = source && (await soundOf(source, { duration, signal }));
  try {
    signal.throwIfAborted();
    const sound = finishedSound(recorded?.reader, parts, mix, speedOf(clip));
    if (!sound)
      throw new Error(
        "There is nothing to hear in this clip. Add music or sounds first.",
      );
    const blob = await writeSound(sound, {
      ...{ seconds, format, signal, maxBytes, onProgress, onStage },
      tags: tagsOf(styled, clip),
      chapters: chaptersIn(styled, clip),
    });
    signal.throwIfAborted();
    onProgress(1);
    return { blob, extension: format };
  } finally {
    recorded?.dispose();
  }
}

/** What a player shows meanwhile. */
function tagsOf(
  { handle, artwork, audioOnly }: Project,
  { title }: Clip,
): SoundTags {
  const inOneRow = (text = "") => text.replace(/\s+/g, " ").trim();
  // Players know no other kinds of pictures.
  const cover =
    audioOnly && /^data:image\/(jpeg|png)[;,]/.test(artwork ?? "")
      ? dataUrlToBlob(artwork!)
      : undefined;
  return {
    title: inOneRow(title),
    artist: inOneRow(handle) || undefined,
    cover,
  };
}

type Opened = { reader: AudioReader; dispose: () => void };
/** What was recorded, or nothing if that has no sound. */
async function soundOf(
  source: Blob,
  options: { duration: number; signal: AbortSignal },
): Promise<Opened | undefined> {
  try {
    return await openSound(source, options);
  } catch (error) {
    options.signal.throwIfAborted();
    if (error instanceof NoAudioError) return;
    if (!(error instanceof SoundUnsupportedError)) throw error;
    // Web Audio reads a few more formats, but needs all of it at once.
    if (
      !fitsInMemory({ duration: options.duration, bytes: source.size }) ||
      typeof OfflineAudioContext === "undefined"
    )
      throw unreadable(error);
    const { channelsOf, decodeAudio } = await import("./decode-audio");
    const planes = await decodeAudio(source).then(channelsOf, (cause) => {
      throw unreadable(cause);
    });
    options.signal.throwIfAborted();
    return { reader: readerOf(planes, MIX_RATE), dispose() {} };
  }
}
const unreadable = (cause: unknown) =>
  new Error(
    "This browser cannot read the sound of this file. Try a current version of Chrome, Edge, Firefox or Safari.",
    { cause },
  );
