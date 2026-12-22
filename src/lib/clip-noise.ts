import type { AudioReader } from "./audio-reader";
import { keptRanges, type ClipRange } from "./cuts";
import { atMixRate } from "./mix-audio";
import { measureNoise, NOISE_SECONDS, type Noise } from "./noise-remover";
import { openSound } from "./open-sound";
import { spliceAudio, splicedDuration, type KeptParts } from "./splice";

/** The kept parts up to this many seconds of the finished clip. */
function firstParts(parts: KeptParts, seconds: number): KeptParts {
  const first: [number, number][] = [];
  let rest = seconds;
  for (const [start, end] of parts) {
    if (rest <= 0) break;
    first.push([start, Math.min(end, start + rest)]);
    rest -= end - start;
  }
  return first;
}

/** How the noise at the beginning of some kept parts sounds. */
export async function noiseUnder(
  source: AudioReader,
  parts: KeptParts,
): Promise<Noise | undefined> {
  const first = firstParts(parts, NOISE_SECONDS);
  const sound = atMixRate(spliceAudio(source, first));
  const { sampleRate, numberOfChannels } = sound.metadata;
  const planes = Array.from(
    { length: numberOfChannels },
    // Resampling may round up to one more frame.
    () => new Float32Array(Math.ceil(splicedDuration(first) * sampleRate) + 1),
  );
  let filled = 0;
  await sound.decode((chunk) => {
    for (const [side, plane] of planes.entries())
      plane.set(chunk.planes[side].subarray(0, plane.length - filled), filled);
    filled = Math.min(planes[0].length, filled + chunk.numberOfFrames);
  });
  return measureNoise(
    planes.map((plane) => plane.subarray(0, filled)),
    sampleRate,
  );
}

/** What was measured before, because every clip is heard more than once. */
const known = new WeakMap<Blob, Map<string, Noise | undefined>>();

/**
 * Listens to the first seconds of a clip for the noise under its voices.
 * Undefined where nobody can tell in advance: the remover finds out by itself
 * then, while the clip plays.
 */
export async function noiseOfClip(
  source: Blob,
  clip: ClipRange,
  { duration, signal }: { duration: number; signal: AbortSignal },
): Promise<Noise | undefined> {
  const parts = keptRanges(clip);
  if (!parts.length) return undefined;
  const key = firstParts(parts, NOISE_SECONDS).join();
  const measured = known.get(source) ?? new Map<string, Noise | undefined>();
  known.set(source, measured);
  if (measured.has(key)) return measured.get(key);
  let noise: Noise | undefined;
  try {
    const { reader, dispose } = await openSound(source, { duration, signal });
    try {
      noise = await noiseUnder(reader, parts);
    } finally {
      dispose();
    }
  } catch {
    // An export tells what is wrong with a file, if anything is.
  }
  signal.throwIfAborted();
  measured.set(key, noise);
  return noise;
}
