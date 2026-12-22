import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";
import { cleanAudio } from "./clean-audio";
import { createLimiter } from "./limiter";
import type { Noise } from "./noise-remover";
import { foldToStereo, resampleAudio } from "./resample";
import { GAIN_STEP, NOISE_LEFT, type Gains, type SoundMix } from "./sound-mix";
import { spliceAudio, type KeptParts } from "./splice";
import { stretchAudio } from "./stretch";

/** Every export is mixed and encoded at this rate. */
export const MIX_RATE = 48_000;

/** A decoded track, ready to play again and again from its first sound. */
export type LoadedMusic = {
  /** Two channels at `MIX_RATE`. */
  planes: readonly Float32Array[];
  /** The part that repeats, without silence around it, in frames. */
  from: number;
  to: number;
  /** Makes this track as loud as the mix expects. */
  gain: number;
};

/** A mix together with the music it asks for, and the noise it removes. */
export type LoadedMix = { mix: SoundMix; music?: LoadedMusic; noise?: Noise };

/**
 * The sound of the kept parts of a source as it goes into a file, or undefined
 * where neither the source nor a mix has any.
 */
export function finishedSound(
  source: AudioReader | undefined,
  parts: KeptParts,
  { mix, music, noise }: Partial<LoadedMix> = {},
  speed = 1,
): AudioReader | undefined {
  const recorded = source && atMixRate(spliceAudio(source, parts));
  const clean =
    recorded && mix?.noise
      ? cleanAudio(recorded, { least: NOISE_LEFT[mix.noise], noise })
      : recorded;
  const voice = clean && stretchAudio(clean, speed);
  // Music under a faster clip keeps its own tempo.
  return mix && (voice || music) ? mixAudio(voice, mix, music) : voice;
}
export const atMixRate = (source: AudioReader) =>
  resampleAudio(foldToStereo(source), MIX_RATE);

/** Where a track is after some frames of music, however often it repeats. */
export const musicFrame = (
  { from, to }: Pick<LoadedMusic, "from" | "to">,
  frame: number,
) => from + (frame % (to - from));

/** Multiplies each sample with the gain that belongs to its moment. */
function applyGains(plane: Float32Array, gains: Gains, start: number) {
  const step = 1 / (GAIN_STEP * MIX_RATE);
  const last = gains.length - 1;
  for (let index = 0; index < plane.length; index++) {
    const place = (start + index) * step;
    const before = Math.min(last, Math.floor(place));
    const gain = gains[before];
    const next = gains[Math.min(last, before + 1)];
    plane[index] *= gain + (next - gain) * (place - before);
  }
}

/**
 * The finished sound of a clip that starts at zero, as one run of frames: its
 * voice, the music under it, and nothing louder than a file can hold. A video
 * without sound can still have music.
 */
export function mixAudio(
  voice: AudioReader | undefined,
  mix: SoundMix,
  music?: LoadedMusic,
): AudioReader {
  const source = voice && atMixRate(voice);
  const numberOfChannels = music ? 2 : (source?.metadata.numberOfChannels ?? 1);
  return {
    metadata: { sampleRate: MIX_RATE, numberOfChannels },
    async decode(consume, { onProgress } = {}) {
      const total = Math.round(mix.duration * MIX_RATE);
      const limiter = mix.limited
        ? createLimiter(numberOfChannels, MIX_RATE)
        : undefined;
      const delay = limiter?.delay ?? 0;
      const skipped = Math.round((mix.music?.start ?? 0) * MIX_RATE);
      let mixed = 0;
      let written = 0;

      const finish = async (planes: Float32Array[]) => {
        limiter?.process(planes);
        const frames = planes[0].length;
        // The limiter answers late: first with nothing, then beyond the end.
        const from = Math.min(frames, Math.max(0, delay - mixed));
        const to = Math.min(frames, from + total - written);
        mixed += frames;
        if (to <= from) return;
        await consume({
          startFrame: written,
          sampleRate: MIX_RATE,
          numberOfChannels,
          numberOfFrames: to - from,
          planes:
            to - from === frames
              ? planes
              : planes.map((plane) => plane.slice(from, to)),
        });
        written += to - from;
      };
      const add = async (sound: readonly Float32Array[]) => {
        const planes = Array.from({ length: numberOfChannels }, (_, side) =>
          Float32Array.from(sound[side] ?? sound[0]),
        );
        const frames = planes[0].length;
        if (mix.mono && sound.length === 2)
          for (let index = 0; index < frames; index++) {
            const middle = (sound[0][index] + sound[1][index]) / 2;
            for (const plane of planes) plane[index] = middle;
          }
        for (const plane of planes) applyGains(plane, mix.voice, mixed);
        if (music && mix.music)
          for (const [side, plane] of planes.entries()) {
            const track = music.planes[side] ?? music.planes[0];
            const bed = new Float32Array(frames);
            for (let index = 0; index < frames; index++)
              bed[index] =
                music.gain * track[musicFrame(music, skipped + mixed + index)];
            applyGains(bed, mix.music.gains, mixed);
            for (let index = 0; index < frames; index++)
              plane[index] += bed[index];
          }
        await finish(planes);
      };

      if (source)
        await source.decode((chunk) => add(chunk.planes), {
          endTime: mix.duration,
          onProgress,
        });
      while (written < total) {
        const frames = Math.min(MAX_CHUNK_FRAMES, total + delay - mixed);
        await add([new Float32Array(frames)]);
      }
    },
  };
}
