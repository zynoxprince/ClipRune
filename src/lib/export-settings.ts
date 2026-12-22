import { ASPECTS, type Aspect } from "./types";
export type ExportResolution = 720 | 1080;
export type ExportEngine = "auto" | "capture";
export function maxExportSeconds(resolution: ExportResolution) {
  return resolution === 1080 ? 300 : 600;
}
/** What encoders aim for, in bits per second. */
export const AUDIO_BITRATE = 192_000;
export const videoBitrate = (resolution: ExportResolution) =>
  resolution === 1080 ? 10_000_000 : 6_000_000;
/** Videos are hardly ever larger than this, and often a lot smaller. */
export const largestBytes = (seconds: number, resolution: ExportResolution) =>
  (seconds * (videoBitrate(resolution) + AUDIO_BITRATE)) / 8;
export function exportSize(aspect: Aspect, resolution: ExportResolution) {
  const ratio = ASPECTS[aspect];
  return ratio < 1
    ? { width: resolution, height: Math.round(resolution / ratio / 2) * 2 }
    : { width: Math.round((resolution * ratio) / 2) * 2, height: resolution };
}
