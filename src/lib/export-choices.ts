import { z } from "zod";
import {
  fitsOneClip,
  maxExportSeconds,
  type ExportEngine,
  type ExportFormat,
  type ExportResolution,
  type SoundFormat,
  type VideoFormat,
} from "./export-settings";

const choices = z.object({
  video: z.enum(["mp4", "webm"]).catch("mp4"),
  sound: z.enum(["mp3", "m4a", "wav"]).catch("mp3"),
  resolution: z.union([z.literal(720), z.literal(1080)]).catch(720),
}) satisfies z.ZodType<{
  video: VideoFormat;
  sound: SoundFormat;
  resolution: ExportResolution;
}>;
/** The files that somebody likes to have. They are kept in this browser. */
export type ExportChoices = z.infer<typeof choices>;

/** A video, or nothing but what is heard in it. */
export type ExportKind = "video" | "sound";
/** Everything that can be said about a file before it is made. */
export type ExportSettings = ExportChoices & {
  kind: ExportKind;
  engine: ExportEngine;
};
export const formatOf = ({
  kind,
  video,
  sound,
}: Pick<ExportSettings, "kind" | "video" | "sound">): ExportFormat =>
  kind === "video" ? video : sound;

/** What clips of these lengths need, whatever was chosen for others before. */
export const suited = (
  seconds: readonly number[],
): Partial<ExportSettings> => ({
  // Nothing else can be made of whole podcasts.
  ...(seconds.length > 0 &&
    !seconds.some((length) => fitsOneClip(length)) && { kind: "sound" }),
  ...(seconds.some((length) => length > maxExportSeconds(1080)) && {
    resolution: 720,
  }),
});

const KEY = "cliprune:export";
export function readExportChoices(): ExportChoices {
  let stored: unknown;
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    // Unreadable or not allowed: everybody starts with the usual ones.
  }
  return choices.catch(() => choices.parse({})).parse(stored);
}
/**
 * What was exported in the end counts for the next time. Recording in real time
 * is only for when something went wrong, and most people want videos.
 */
export function keepExportChoices({ video, sound, resolution }: ExportChoices) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ video, sound, resolution }));
  } catch {
    // They are only a convenience.
  }
}
