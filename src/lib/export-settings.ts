import { ASPECTS, type Aspect, type Project } from "./types";
export type VideoFormat = "mp4" | "webm";
/** Files with nothing but the sound of a clip, as browsers call them. */
export const SOUND_TYPES = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
} as const;
export type SoundFormat = keyof typeof SOUND_TYPES;
export const isSoundFormat = (format: string): format is SoundFormat =>
  Object.hasOwn(SOUND_TYPES, format);
export type ExportFormat = VideoFormat | SoundFormat;
export const isExportFormat = (format: string): format is ExportFormat =>
  format === "mp4" || format === "webm" || isSoundFormat(format);
export type ExportResolution = 720 | 1080;
export type ExportEngine = "auto" | "capture";
/**
 * How long a video can get. Recordings run in real time and are finished in
 * memory. Everything else stays well below the largest file at this length.
 */
export function maxExportSeconds(
  resolution: ExportResolution,
  engine: ExportEngine = "auto",
) {
  const minutes =
    engine === "capture" ? { 720: 10, 1080: 5 } : { 720: 30, 1080: 20 };
  return minutes[resolution] * 60;
}
/**
 * Longer videos cannot be exported as they are, only in parts. A recording that
 * has no picture of its own is there to be heard, which has no such limit.
 */
export const fitsOneClip = (
  seconds: number,
  { audioOnly }: Pick<Project, "audioOnly"> = {},
) => !!audioOnly || seconds <= maxExportSeconds(720);
/** What encoders aim for, in bits per second. */
export const AUDIO_BITRATE = 192_000;
/**
 * The same for a file with only sound, which gets half of that for every side.
 * WAV leaves nothing out: 16 bits for each of 48,000 samples in a second.
 */
export const soundBitrate = (format: SoundFormat, sides = 2) =>
  sides * (format === "wav" ? 16 * 48_000 : AUDIO_BITRATE / 2);
/** How large a file with so many seconds of sound gets. */
export const soundBytes = (seconds: number, format: SoundFormat, sides = 2) =>
  (seconds * soundBitrate(format, sides)) / 8;
/** Pictures per second of every finished video. */
export const FRAME_RATE = 30;
export const videoBitrate = (resolution: ExportResolution) =>
  resolution === 1080 ? 10_000_000 : 6_000_000;
/** The same for a recording, so that even a long one fits into its limit. */
export function recordingBitrate(
  resolution: ExportResolution,
  seconds: number,
  maxBytes: number,
) {
  const fitting = (maxBytes * 8 * 0.9) / seconds - AUDIO_BITRATE;
  const wanted = Math.min(videoBitrate(resolution), fitting);
  return Math.round(Math.max(1_000_000, wanted));
}
/** Videos are hardly ever larger than this, and often a lot smaller. */
export const largestBytes = (seconds: number, resolution: ExportResolution) =>
  (seconds * (videoBitrate(resolution) + AUDIO_BITRATE)) / 8;
export function exportSize(aspect: Aspect, resolution: ExportResolution) {
  const ratio = ASPECTS[aspect];
  return ratio < 1
    ? { width: resolution, height: Math.round(resolution / ratio / 2) * 2 }
    : { width: Math.round((resolution * ratio) / 2) * 2, height: resolution };
}
