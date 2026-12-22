import { keptRanges, type ClipRange } from "./cuts";
import { overallLoudness, SILENT } from "./loudness";
import type { Waveform } from "./waveform";

/** The same room is heard this many seconds before and after a clip. */
const AROUND = 30;
/** Somebody has to be silent for so many seconds in all to tell. */
const ENOUGH = 0.6;
/**
 * Noise that is closer to the voice than this many decibels disturbs people
 * who listen closely. Publishers of audiobooks accept no more than that.
 */
export const DISTURBING = 40;

/**
 * How many decibels the noise in the pauses of a clip is below its voices, or
 * undefined where nobody can tell: without pauses, or before somebody listened.
 */
export function noiseBelowVoice(
  waveform: Waveform | undefined,
  clip: ClipRange,
): number | undefined {
  const { loudness, quiet, duration = 0 } = waveform ?? {};
  const kept = keptRanges(clip);
  if (!loudness?.length || !quiet?.length || !kept.length) return undefined;
  const size = duration / loudness.length;
  const windows = (start: number, end: number) =>
    loudness.slice(
      Math.max(0, Math.ceil(start / size)),
      Math.max(0, Math.floor(end / size)),
    );
  const from = kept[0][0] - AROUND;
  const to = kept[kept.length - 1][1] + AROUND;
  const pauses = quiet
    .filter(([start, end]) => end > from && start < to)
    .flatMap(([start, end]) => windows(start, end));
  if (pauses.length * size < ENOUGH) return undefined;
  const voice = overallLoudness(
    kept.flatMap(([start, end]) =>
      loudness
        .slice(Math.floor(start / size), Math.ceil(end / size))
        .map((level) => -level),
    ),
  );
  if (voice === undefined) return undefined;
  // Noise goes on, while words only fade into a pause. An average would be about
  // those few moments wherever a recording is muted in between.
  const usual = pauses.sort((a, b) => a - b)[Math.ceil(pauses.length / 2) - 1];
  return usual < SILENT ? voice + usual : SILENT;
}
