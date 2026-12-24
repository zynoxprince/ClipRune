import { ASPECTS, type Aspect } from "./types";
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
/** Longer videos cannot be exported as they are, only in parts. */
export const fitsOneClip = (seconds: number) =>
  seconds <= maxExportSeconds(720);
/** What encoders aim for, in bits per second. */
export const AUDIO_BITRATE = 192_000;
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
