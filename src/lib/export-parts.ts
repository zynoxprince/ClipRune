import { keptRanges, outputDuration } from "./cuts";
import type { KeptParts } from "./splice";
import type { Clip, Project } from "./types";

/** What an export makes of a clip: something, or it says what is wrong. */
export function partsOf(
  { duration }: Pick<Project, "duration">,
  clip: Clip,
): { parts: KeptParts; seconds: number } {
  if (
    !Number.isFinite(clip.start) ||
    !Number.isFinite(clip.end) ||
    clip.start < 0 ||
    clip.end <= clip.start ||
    clip.end > duration + 0.1
  )
    throw new Error("Choose a valid clip range before exporting.");
  const parts = keptRanges(clip);
  const seconds = outputDuration(clip);
  if (!parts.length || seconds < 0.2)
    throw new Error("These cuts remove the whole clip. Restore some footage.");
  return { parts, seconds };
}
/** Only the sample needs no file. */
export const withoutSource = ({ audioOnly }: Pick<Project, "audioOnly">) =>
  new Error(
    audioOnly
      ? "Reattach the recording before exporting."
      : "Reattach the source video before exporting.",
  );
