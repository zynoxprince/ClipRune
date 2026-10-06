import { ASPECTS, type Aspect } from "./types";
export type ExportResolution = 720 | 1080;
export type ExportEngine = "auto" | "capture";
export function maxExportSeconds(resolution: ExportResolution) {
  return resolution === 1080 ? 300 : 600;
}
export function exportSize(aspect: Aspect, resolution: ExportResolution) {
  const ratio = ASPECTS[aspect];
  return ratio < 1
    ? { width: resolution, height: Math.round(resolution / ratio / 2) * 2 }
    : { width: Math.round((resolution * ratio) / 2) * 2, height: resolution };
}
