import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";
import { keptRanges, outputDuration, speedOf, type ClipRange } from "./cuts";
import { createLimiter } from "./limiter";
import { MIX_RATE } from "./mix-audio";
import {
  gainAt,
  GAIN_STEP,
  roomFor,
  stepsIn,
  TARGET_LOUDNESS,
  withoutBreaks,
  type Gains,
  type Range,
} from "./sound-mix";
import { HALF_FADE, type KeptParts } from "./splice";
import { stretchAudio } from "./stretch";
import type { SoundSettings } from "./types";
import {
  heardPieces,
  talkTimes,
  voiceTrack,
  type VoiceTake,
} from "./voice-takes";

/** What becomes of a video's own sound while somebody talks over it. */
export type OwnSound = "quieter" | "keep" | "off";
/** A voice-over the way somebody wants it. */
export type VoiceOver = {
  takes: readonly VoiceTake[];
  /** How loud the voice is, compared to what fits the video, in percent. */
  volume: number;
  own: OwnSound;
  /** What is left of the video's own sound if it gets quieter, in percent. */
  left: number;
  /** What fits the video, in LUFS. As loud as usual if nobody knows. */
  loudness?: number;
};

/** How loud the video's own sound stays, for every step of a finished clip. */
export function ownGains(
  { own, left }: Pick<VoiceOver, "own" | "left">,
  /** When somebody talks over it. */
  talk: readonly Range[],
  duration: number,
): Gains {
  const count = stepsIn(duration);
  if (own === "off") return new Float32Array(count);
  const gains = new Float32Array(count).fill(1);
  if (own === "keep") return gains;
  const room = roomFor(withoutBreaks(talk), count);
  return gains.map((_, index) => 1 - (1 - left / 100) * room[index]);
}

/**
 * What the volume of a clip means for a voice over it, which is as loud as it
 * should be in any case. What makes the video quieter becomes a part of it, and
 * what makes everything louder later does not make the voice too loud.
 */
export function besideVolume({ volume = 100 }: SoundSettings) {
  return {
    own: Math.min(100, volume) / 100,
    voice: 100 / Math.max(100, volume),
  };
}

/** A stretch of a finished clip, as the parts of the source it is made of. */
export function inSourceOf(clip: ClipRange, ranges: readonly Range[]): Range[] {
  const speed = speedOf(clip);
  let before = 0;
  return keptRanges(clip).flatMap(([start, end]) => {
    const own = before;
    before += end - start;
    return ranges.flatMap(([from, to]): Range[] => {
      const begins = Math.max(start, start + from * speed - own);
      const ends = Math.min(end, start + to * speed - own);
      return ends > begins ? [[begins, ends]] : [];
    });
  });
}

/** A voice and all that makes room for it, by the time of the video. */
export type Overdub = {
  /** The parts of the video that the clip shows. */
  kept: KeptParts;
  /**
   * What is said in them, as if they followed each other: one channel at
   * `MIX_RATE`. In a clip that plays faster, it is slower by as much.
   */
  voice: Float32Array;
  /** How loud the video itself stays meanwhile, by the time of the clip. */
  own: Gains;
  /** Seconds of the video that go by in one second of the clip. */
  speed: number;
};

/** Gets a voice-over ready to become a part of the video. */
export async function overdubFor(
  clip: ClipRange,
  { takes, volume, loudness = TARGET_LOUDNESS, ...room }: VoiceOver,
  {
    levels = besideVolume({}),
    hidden = [],
  }: {
    levels?: ReturnType<typeof besideVolume>;
    /** What nobody gets to hear of the video, in seconds of the clip. */
    hidden?: readonly Range[];
  } = {},
): Promise<Overdub> {
  const duration = outputDuration(clip);
  const speed = speedOf(clip);
  const pieces = heardPieces(takes, duration);
  const talk = talkTimes(pieces);
  const own = ownGains(room, talk, duration).map((gain) => gain * levels.own);
  silence(own, meanwhile(hidden, talk));
  const said = voiceTrack(pieces, duration, loudness);
  const gain = (levels.voice * volume) / 100;
  for (let index = 0; index < said.length; index++) said[index] *= gain;
  return {
    kept: keptRanges(clip),
    voice: speed === 1 ? said : await slowed(said, speed),
    own,
    speed,
  };
}
/** Those that somebody talks over. Elsewhere, they stay what they are. */
export const meanwhile = (
  hidden: readonly Range[],
  talk: readonly Range[],
): Range[] =>
  hidden.filter(([start, end]) =>
    withoutBreaks(talk).some(([from, to]) => from < end && to > start),
  ) as Range[];
/** Takes everything out of these times, and a step around them. */
export function silence(gains: Gains, times: readonly Range[]) {
  for (const [start, end] of times)
    gains.fill(
      0,
      Math.max(0, Math.floor(start / GAIN_STEP)),
      Math.ceil(end / GAIN_STEP) + 1,
    );
}

/** The same voice for longer, so that it is as before in a faster clip. */
async function slowed(samples: Float32Array, speed: number) {
  const longer = new Float32Array(Math.round(samples.length * speed));
  await stretchAudio(readerOf(samples), 1 / speed).decode(
    ({ planes: [plane], startFrame }) => {
      longer.set(plane.subarray(0, longer.length - startFrame), startFrame);
    },
  );
  return longer;
}

/** So many seconds in which there is nothing to hear, for a silent video. */
export const readerOfSilence = (seconds: number): AudioReader => ({
  metadata: { sampleRate: MIX_RATE, numberOfChannels: 1 },
  async decode(consume) {
    const frames = Math.round(seconds * MIX_RATE);
    for (let from = 0; from < frames; from += MAX_CHUNK_FRAMES) {
      const numberOfFrames = Math.min(MAX_CHUNK_FRAMES, frames - from);
      await consume({
        startFrame: from,
        sampleRate: MIX_RATE,
        numberOfChannels: 1,
        numberOfFrames,
        planes: [new Float32Array(numberOfFrames)],
      });
    }
  },
});
/** One channel at `MIX_RATE` that is there already, as if it was read. */
export const readerOf = (samples: Float32Array): AudioReader => ({
  metadata: { sampleRate: MIX_RATE, numberOfChannels: 1 },
  async decode(consume) {
    for (let from = 0; from < samples.length; from += MAX_CHUNK_FRAMES) {
      const plane = samples.subarray(from, from + MAX_CHUNK_FRAMES);
      await consume({
        startFrame: from,
        sampleRate: MIX_RATE,
        numberOfChannels: 1,
        numberOfFrames: plane.length,
        planes: [plane],
      });
    }
  },
});

/** The video is as loud as before so many seconds outside of what is shown. */
const RETURNS_WITHIN = 0.05;
/** Exports still take a few samples from there, where two parts meet. */
const STAYS_FOR = 0.01;
/** Up to so many seconds, a voice goes on in what is cut out. */
const REACH = 0.01;
/** So long before a voice begins, and after it, nothing is limited. */
const NEAR_SECONDS = 1;
/** How often the gain of the video is looked up, in frames. */
const BLOCK = 48;

/**
 * The sound of a video with a voice over some of it. Everything that the clip
 * does not show stays as it is.
 */
export function talkOver(
  /** At `MIX_RATE`. */
  source: AudioReader,
  { kept, voice, own, speed }: Overdub,
): AudioReader {
  const { numberOfChannels } = source.metadata;
  const frame = (seconds: number) => Math.round(seconds * MIX_RATE);
  let seconds = 0;
  const parts = kept.map(([start, end], index) => {
    const before = seconds;
    seconds += end - start;
    const [from, to] = [frame(start), frame(end)];
    const gapBefore = from - frame(kept[index - 1]?.[1] ?? -Infinity);
    const gapAfter = frame(kept[index + 1]?.[0] ?? Infinity) - to;
    return { start, end, before, from, to, gapBefore, gapAfter };
  });
  /** How much of a voice there is around a place where two parts meet. */
  const around = ({ from, to }: (typeof parts)[number], gap: number) => {
    const room = Math.floor(gap / 2);
    const half = Math.min(frame(HALF_FADE), Math.floor((to - from) / 2), room);
    const reach = Math.min(frame(REACH), room);
    // Exports blend both sides there, which would make a voice louder that is
    // the same on either of them.
    return (outside: number) => {
      if (outside < -half) return 1;
      if (outside >= half)
        return Math.max(0, reach - outside) / Math.max(1, reach - half);
      const share = ((outside + half + 0.5) / (2 * half)) * (Math.PI / 2);
      return 1 / (Math.sin(share) + Math.cos(share));
    };
  };
  const first = parts[0].from - frame(STAYS_FOR + RETURNS_WITHIN);
  const last = parts[parts.length - 1].to + frame(STAYS_FOR + RETURNS_WITHIN);
  /** What remains of the video at some moment, given the part it is near. */
  const gainNear = (part: (typeof parts)[number], time: number) => {
    const inside = Math.min(part.end, Math.max(part.start, time));
    const gain = gainAt(own, (part.before + inside - part.start) / speed);
    const outside = Math.max(0, Math.abs(time - inside) - STAYS_FOR);
    return gain + (1 - gain) * Math.min(1, outside / RETURNS_WITHIN);
  };

  return {
    metadata: source.metadata,
    async decode(consume, { onProgress } = {}) {
      const limiter = createLimiter(numberOfChannels, MIX_RATE);
      const { delay } = limiter;
      /** The last frames, because what is limited comes later. */
      let late = Array.from(
        { length: numberOfChannels },
        () => new Float32Array(delay),
      );
      let read = 0;
      let near = 0;

      /** The sound from here on, with the voice in it. */
      const mixed = (planes: readonly Float32Array[]) => {
        const start = read;
        const end = start + planes[0].length;
        const result = planes.map((plane) => plane.slice());
        for (let from = Math.max(start, first); from < Math.min(end, last);) {
          const to = Math.min(end, last, from + BLOCK);
          while (
            near < parts.length - 1 &&
            from - parts[near].to > parts[near + 1].from - from
          )
            near++;
          const gain = gainNear(parts[near], from / MIX_RATE);
          const step =
            (gainNear(parts[near], to / MIX_RATE) - gain) / (to - from);
          for (const plane of result)
            for (let at = from; at < to; at++)
              plane[at - start] *= gain + step * (at - from);
          from = to;
        }
        for (const part of parts) {
          const reach = frame(REACH);
          const from = Math.max(start, part.from - (part.before && reach));
          const isLast = part === parts[parts.length - 1];
          const to = Math.min(end, part.to + (isLast ? 0 : reach));
          if (from >= to) continue;
          const begins = around(part, part.gapBefore);
          const ends = around(part, part.gapAfter);
          const offset = frame(part.before) - part.from;
          for (let at = from; at < to; at++) {
            const weight =
              (part.before ? begins(part.from - 1 - at) : 1) *
              (isLast ? 1 : ends(at - part.to));
            const value = weight * (voice[at + offset] ?? 0);
            for (const plane of result) plane[at - start] += value;
          }
        }
        return result;
      };
      /** The same, `delay` frames later, and never too loud for a file. */
      const finished = (planes: readonly Float32Array[]) => {
        const start = read;
        const frames = planes[0].length;
        const loud = mixed(planes);
        const later = loud.map((plane, side) => {
          const line = new Float32Array(delay + frames);
          line.set(late[side]);
          line.set(plane, delay);
          return line;
        });
        late = later.map((line) => line.slice(frames));
        const dry = later.map((line) => line.subarray(0, frames));
        const margin = frame(NEAR_SECONDS);
        if (start + frames < first - margin || start > last + margin)
          return dry.map((plane) => plane.slice());
        limiter.process(loud);
        const fade = frame(RETURNS_WITHIN);
        for (let index = 0; index < frames; index++) {
          const at = start + index - delay;
          const inside = Math.min(at - first, last - at) / fade + 1;
          const share = Math.max(0, Math.min(1, inside));
          for (const [side, plane] of loud.entries()) {
            const before = dry[side][index];
            // Where nothing was too loud, this is the very same.
            plane[index] = before + share * (plane[index] - before);
          }
        }
        return loud;
      };

      let written = 0;
      const hand = async (planes: readonly Float32Array[], total: number) => {
        const ready = finished(planes);
        const frames = planes[0].length;
        const from = Math.min(frames, Math.max(0, delay - read));
        const to = Math.min(frames, from + total - written);
        read += frames;
        if (to <= from) return;
        await consume({
          startFrame: written,
          sampleRate: MIX_RATE,
          numberOfChannels,
          numberOfFrames: to - from,
          planes: ready.map((plane) => plane.slice(from, to)),
        });
        written += to - from;
      };
      await source.decode(({ planes }) => hand(planes, Infinity), {
        onProgress,
      });
      const total = read;
      if (total)
        await hand(
          Array.from(
            { length: numberOfChannels },
            () => new Float32Array(delay),
          ),
          total,
        );
    },
  };
}
