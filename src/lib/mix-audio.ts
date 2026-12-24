import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";
import { cleanAudio } from "./clean-audio";
import { isFilmSound, soundKey } from "./effect-sounds";
import { createLimiter } from "./limiter";
import type { Noise } from "./noise-remover";
import { foldToStereo, resampleAudio, type Clock } from "./resample";
import {
  GAIN_STEP,
  NOISE_LEFT,
  type Gains,
  type Range,
  type SoundMix,
} from "./sound-mix";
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

/** A sound that is ready to be heard over a clip. */
export type LoadedSound = {
  /** One or two channels at `MIX_RATE`. */
  planes: readonly Float32Array[];
  /** Seconds until its peak. */
  lead: number;
  /** One that can go on begins again after so many seconds. */
  every?: number;
};
/** Those that a mix asks for, by the `soundKey` of each. */
export type LoadedSounds = ReadonlyMap<string, LoadedSound>;

/** A mix together with all that it asks for, and the noise it removes. */
export type LoadedMix = {
  mix: SoundMix;
  music?: LoadedMusic;
  noise?: Noise;
  sounds?: LoadedSounds;
};

/** Whether something is heard that is not in the video itself. */
export const addsSound = ({ music, sounds }: Partial<LoadedMix> = {}) =>
  !!music || !!sounds?.size;

/**
 * The sound of the kept parts of a source as it goes into a file, or undefined
 * where neither the source nor a mix has any.
 */
export function finishedSound(
  source: AudioReader | undefined,
  parts: KeptParts,
  { mix, music, noise, sounds }: Partial<LoadedMix> = {},
  speed = 1,
): AudioReader | undefined {
  const recorded = source && atMixRate(spliceAudio(source, parts));
  const clean =
    recorded && mix?.noise
      ? cleanAudio(recorded, { least: NOISE_LEFT[mix.noise], noise })
      : recorded;
  const voice = clean && stretchAudio(clean, speed);
  // Music under a faster clip keeps its own tempo.
  return mix && (voice || addsSound({ music, sounds }))
    ? mixAudio(voice, mix, music, sounds)
    : voice;
}
/** As it is mixed, maybe by the time of something else. */
export const atMixRate = (source: AudioReader, clock?: Clock) =>
  resampleAudio(foldToStereo(source), MIX_RATE, clock);

/** Where a track is after some frames of music, however often it repeats. */
export const musicFrame = (
  { from, to }: Pick<LoadedMusic, "from" | "to">,
  frame: number,
) => from + (frame % (to - from));

/** A sound with all that is heard of it. */
export type PlacedSound = LoadedSound & {
  /** The same for as long as nobody changes anything about it. */
  key: string;
  /** When its peak is heard, in seconds of the finished clip. */
  time: number;
  gain: number;
  /** It belongs to a picture that moves, and has to go along with that. */
  isSeen?: boolean;
};
/** All sounds of a mix that are there. */
export const placedSounds = (
  { sounds }: SoundMix,
  loaded?: LoadedSounds,
): PlacedSound[] =>
  (sounds?.list ?? []).flatMap(({ sound, time, gain, seconds }) => {
    const key = soundKey(sound);
    const found = loaded?.get(key);
    if (!found) return [];
    return [
      {
        ...(seconds ? lasting(found, seconds) : found),
        time,
        gain,
        key: [key, time, seconds].join(),
        ...(isFilmSound(sound) && { isSeen: true }),
      },
    ];
  });
/** Seconds in which a sound leaves that would still go on. */
const LEAVING = 0.015;
/** So many seconds of a sound, again and again if it is one that can go on. */
export function lasting(sound: LoadedSound, seconds: number): LoadedSound {
  const frames = Math.round(seconds * MIX_RATE);
  const leaving = Math.min(frames, LEAVING * MIX_RATE);
  const again = sound.every ? Math.round(sound.every * MIX_RATE) : frames;
  const planes = sound.planes.map((plane) => {
    const heard = new Float32Array(frames);
    // The end of one can still be there when the next has begun.
    for (let from = 0; from < frames; from += again)
      for (let at = from; at < Math.min(frames, from + plane.length); at++)
        heard[at] += plane[at - from];
    for (let left = 0; left < leaving; left++)
      heard[frames - 1 - left] *= (left + 1) / leaving;
    return heard;
  });
  return { ...sound, planes };
}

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

/** In so many seconds a voice leaves, and comes back. */
const LEAVES_WITHIN = 0.01;
/** Takes everything out of these times that nobody gets to hear. */
function hide(plane: Float32Array, times: readonly Range[], start: number) {
  const leaving = LEAVES_WITHIN * MIX_RATE;
  for (const [begins, ends] of times) {
    const from = Math.floor(begins * MIX_RATE) - start;
    const to = Math.ceil(ends * MIX_RATE) - start;
    const last = Math.min(plane.length, to + leaving);
    for (let index = Math.max(0, from - leaving); index < last; index++)
      plane[index] *= Math.max(0, from - index, index - to) / leaving;
  }
}

/**
 * The finished sound of a clip that starts at zero, as one run of frames: its
 * voice, the music under it, the sounds over it, and nothing louder than a file
 * can hold. A video without sound can still have all others.
 */
export function mixAudio(
  voice: AudioReader | undefined,
  mix: SoundMix,
  music?: LoadedMusic,
  sounds?: LoadedSounds,
): AudioReader {
  const source = voice && atMixRate(voice);
  const placed = placedSounds(mix, sounds).map((sound) => {
    const from = Math.round((sound.time - sound.lead) * MIX_RATE);
    return { ...sound, from, to: from + sound.planes[0].length };
  });
  const numberOfChannels =
    music || placed.length ? 2 : (source?.metadata.numberOfChannels ?? 1);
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
        for (const plane of planes) {
          applyGains(plane, mix.voice, mixed);
          hide(plane, mix.hidden ?? [], mixed);
        }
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
        const heard = placed.filter(
          ({ from, to }) => from < mixed + frames && to > mixed,
        );
        if (heard.length && mix.sounds)
          for (const [side, plane] of planes.entries()) {
            const over = new Float32Array(frames);
            for (const { planes, from, to, gain } of heard) {
              const sound = planes[side] ?? planes[0];
              const end = Math.min(frames, to - mixed);
              for (let index = Math.max(0, from - mixed); index < end; index++)
                over[index] += gain * sound[mixed + index - from];
            }
            applyGains(over, mix.sounds.gains, mixed);
            for (let index = 0; index < frames; index++)
              plane[index] += over[index];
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
