import { hiddenTimes } from "./bleep-times";
import { clipSounds, filmSounds, type HeardSound } from "./clip-sounds";
import { keptRanges, speedOf, type ClipRange, type Sound } from "./cuts";
import { amplitude, loudnessOf, overallLoudness, powerOf } from "./loudness";
import { shared, wordedParts } from "./said";
import { splicedDuration, type KeptParts } from "./splice";
import type {
  Clip,
  MusicChoice,
  NoiseChoice,
  Project,
  SoundSettings,
} from "./types";
import type { Waveform } from "./waveform";

/** Apps play posts about this loud; a quieter one sounds weak among others. */
export const TARGET_LOUDNESS = -14;
export const SOUND_DEFAULTS = {
  volume: 100,
  musicVolume: 50,
  musicDucking: 70,
  soundVolume: 50,
} as const;

/**
 * What is left of steady noise, as a share of its amplitude: 12 or 24 dB less.
 * Some has to stay, or every word would seem to come from another room.
 */
export const NOISE_LEFT = { reduce: 0.25, remove: 0.06 } as const;

/** Gains by time: one for every step, moving in a straight line between. */
export type Gains = Float32Array;
export const GAIN_STEP = 0.02;
export function gainAt(gains: Gains, time: number): number {
  const place = Math.min(gains.length - 1, Math.max(0, time / GAIN_STEP));
  const before = Math.floor(place);
  const next = gains[Math.min(gains.length - 1, before + 1)];
  return gains[before] + (next - gains[before]) * (place - before);
}

/** How a finished clip sounds, in seconds of that clip without its cuts. */
export type SoundMix = {
  duration: number;
  /** For the sound of the video itself. */
  voice: Gains;
  /** When nobody gets to hear any of it, in this order. */
  hidden?: readonly Range[];
  mono: boolean;
  /** What to do with noise under it, before anything else. */
  noise?: Exclude<NoiseChoice, "keep">;
  /** The result may be louder than a file can hold, so peaks need catching. */
  limited: boolean;
  music?: {
    choice: MusicChoice;
    /** Seconds of the track to skip. */
    start: number;
    /** For a track that is as loud as `TARGET_LOUDNESS`. */
    gains: Gains;
  };
  /** Sounds on top of all that, or instead of what nobody gets to hear. */
  sounds?: {
    list: readonly HeardSound[];
    /** How all of them come and go with the clip. */
    gains: Gains;
  };
};

export type Range = readonly [start: number, end: number];
/** What is known about when somebody speaks, and how loud. */
type Heard = Pick<Project, "cues"> & Sound;

const smooth = (share: number) =>
  Math.sin((Math.min(1, Math.max(0, share)) * Math.PI) / 2) ** 2;
const clamp = (value: number, limit: number) =>
  Math.min(limit, Math.max(-limit, value));

/** One for every step of a finished clip, and one more for its end. */
export const stepsIn = (duration: number) =>
  Math.max(1, Math.ceil(duration / GAIN_STEP) + 1);
/** How all of a clip comes and goes, by its time. */
export function fadesOf(
  { fadeIn = 0, fadeOut = 0 }: SoundSettings,
  duration: number,
): (time: number) => number {
  // Fades that are longer than the clip share it.
  const squeeze = Math.min(1, duration / Math.max(fadeIn + fadeOut, 1e-6));
  return fade(duration, fadeIn * squeeze, fadeOut * squeeze);
}
const fade =
  (duration: number, fadeIn: number, fadeOut: number) => (time: number) =>
    (fadeIn ? smooth(time / fadeIn) : 1) *
    (fadeOut ? smooth((duration - time) / fadeOut) : 1);

/** The mix for a clip, or undefined where its sound stays as recorded. */
export function soundMix(
  /** With the clip's own settings applied. */
  project: Heard & SoundSettings & Partial<Project>,
  clip: ClipRange & Pick<Clip, "texts" | "sounds">,
): SoundMix | undefined {
  const { evenLoudness, music, mono = false } = project;
  const { volume = SOUND_DEFAULTS.volume, fadeIn = 0, fadeOut = 0 } = project;
  const noise = project.noise === "keep" ? undefined : project.noise;
  const louder = volume !== 100 || evenLoudness || fadeIn || fadeOut;
  const kept = keptRanges(clip);
  if (!kept.length) return undefined;
  const sounds = clipSounds(project, clip);
  const films = filmSounds(project, clip);
  const hidden = hiddenTimes(project, clip);
  const adds = !!music || sounds.length > 0 || films.length > 0;
  if (!louder && !adds && !mono && !noise && !hidden.length) return undefined;
  const speed = speedOf(clip);
  const duration = splicedDuration(kept) / speed;
  const count = stepsIn(duration);
  const faded = fadesOf(project, duration);

  const voice = new Float32Array(count).fill(volume / 100);
  const evened = evenLoudness
    ? voiceLevels(project.waveform, kept, speed)
    : undefined;
  for (let index = 0; index < count; index++)
    voice[index] *= amplitude(evened?.[index] ?? 0) * faded(index * GAIN_STEP);

  let under: SoundMix["music"];
  if (music) {
    const amount = (project.musicVolume ?? SOUND_DEFAULTS.musicVolume) / 100;
    const ducking = (project.musicDucking ?? SOUND_DEFAULTS.musicDucking) / 100;
    const level = amount ** 2 * fitting(project, kept);
    const speech = ducking
      ? roomFor(speechTimes(project, kept, speed), count)
      : undefined;
    const ending = Math.min(MUSIC_ENDING, duration / 4);
    const comesAndGoes = fade(duration, MUSIC_BEGINNING, ending);
    const gains = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      const time = index * GAIN_STEP;
      gains[index] =
        level *
        (1 - ducking * (speech?.[index] ?? 0)) *
        comesAndGoes(time) *
        faded(time);
    }
    under = { choice: music, start: project.musicStart ?? 0, gains };
  }
  const level = sounds.length ? soundLevel(project, clip) : 0;
  const list: HeardSound[] = sounds.map((sound) => {
    return { ...sound, gain: sound.gain * level };
  });
  const beside = fitting(project, kept);
  for (const film of films) list.push({ ...film, gain: film.gain * beside });
  // It goes with the volume of the voice that it is heard instead of.
  const beep = BEEP * (volume / 100) * beside;
  if (beeps(project) && beep)
    for (const [time, end] of hidden)
      list.push({ sound: "beep", time, seconds: end - time, gain: beep });
  let over: SoundMix["sounds"];
  if (list.length) {
    const gains = new Float32Array(count);
    const leaves = fade(duration, 0, SOUND_ENDING);
    for (let index = 0; index < count; index++)
      gains[index] = leaves(index * GAIN_STEP) * faded(index * GAIN_STEP);
    over = { list: list.sort((a, b) => a.time - b.time), gains };
  }
  return {
    duration,
    voice,
    ...(hidden.length && { hidden }),
    mono,
    noise,
    limited: volume > 100 || !!evenLoudness || adds,
    music: under,
    sounds: over,
  };
}

/** The same setting has to fit a loud recording and a quiet one. */
function fitting({ evenLoudness, waveform }: Levels, kept: KeptParts) {
  if (evenLoudness || !waveform?.loudness) return 1;
  const loudness = loudnessIn(waveform, kept) ?? TARGET_LOUDNESS;
  return amplitude(clamp(loudness - TARGET_LOUDNESS, MAX_REFERENCE));
}
type Levels = Pick<Project, "waveform"> & SoundSettings;

/** Over a voice, sounds can be this many times as loud as it. */
const LOUDEST_SOUNDS = 1.6;
/** How loud a sound is that is as loud as usual, over a clip. */
export function soundLevel(project: Levels, clip: ClipRange): number {
  const { soundVolume = SOUND_DEFAULTS.soundVolume } = project;
  const kept = keptRanges(clip);
  const level = LOUDEST_SOUNDS * (soundVolume / 100) ** 2;
  return kept.length ? level * fitting(project, kept) : level;
}
/**
 * How loud a beep is where the voice is as loud as `TARGET_LOUDNESS`. A tone
 * that never changes gets on people's nerves, so it is 6 dB quieter.
 */
const BEEP = 0.1;
const beeps = ({ bleepSound = "beep" }: SoundSettings) => bleepSound === "beep";

type Mixed = Parameters<typeof soundMix>;
/** Whether anything is heard over the recording, or instead of it. */
export const hasSounds = (project: Mixed[0], clip?: Mixed[1]): boolean =>
  !!clip &&
  (clipSounds(project, clip).length > 0 ||
    filmSounds(project, clip).length > 0 ||
    (beeps(project) && hiddenTimes(project, clip).length > 0));
/**
 * Whether it matters how loud a recording is: to make it louder or quieter, or
 * for whatever is heard together with it.
 */
export const needsLoudness = (project: Mixed[0], clip?: Mixed[1]): boolean =>
  !!project.evenLoudness || !!project.music || hasSounds(project, clip);

/** What is still heard when a clip is over leaves with it. */
const SOUND_ENDING = 0.12;

/** Music never stops dead, whether or not the whole clip fades out. */
const MUSIC_ENDING = 1.5;
const MUSIC_BEGINNING = 0.04;
/** How far music follows an unusually loud or quiet recording. */
const MAX_REFERENCE = 14;

/** Music returns only where nobody speaks for at least this long. */
const SHORTEST_BREAK = 1.6;
const DUCK_BEFORE = 0.35;
const DUCK_AFTER = 0.3;
const DUCK_RETURN = 0.9;

/** Whether the music can make room for speech. */
export const knowsSpeech = ({ words, waveform, cues }: Heard) =>
  !!words?.length || !!waveform?.quiet || !!cues.length;

/** When somebody speaks in a finished clip, short breaks included. */
export function speechTimes(
  project: Heard,
  kept: KeptParts,
  speed = 1,
): Range[] {
  const times: Range[] = [];
  const spoken = spokenRanges(project, [kept[0][0], kept[kept.length - 1][1]]);
  let next = 0;
  let before = 0;
  for (const [from, to] of kept) {
    while (next < spoken.length && spoken[next][1] <= from) next++;
    for (let at = next; at < spoken.length && spoken[at][0] < to; at++) {
      const start = (Math.max(from, spoken[at][0]) - from + before) / speed;
      const end = (Math.min(to, spoken[at][1]) - from + before) / speed;
      if (end > start) times.push([start, end]);
    }
    before += to - from;
  }
  return withoutBreaks(times);
}
/** The same times, in order, with short breaks as a part of what is said. */
export function withoutBreaks(times: readonly Range[]): Range[] {
  const joined: [number, number][] = [];
  for (const [start, end] of times) {
    const last = joined[joined.length - 1];
    if (last && start - last[1] < SHORTEST_BREAK)
      last[1] = Math.max(last[1], end);
    else joined.push([start, end]);
  }
  return joined;
}
/**
 * Words say it best; without them silence does, or else the captions. Each
 * video of a source has its own.
 */
function spokenRanges(heard: Heard, [start, end]: Range): Range[] {
  const { words = [], waveform, cues } = heard;
  return wordedParts(heard).flatMap(({ hasWords, ...part }) => {
    const inside = shared(part, { start, end });
    if (!inside) return [];
    if (!hasWords && waveform?.quiet)
      return [...between(waveform.quiet, [inside.start, inside.end])];
    return (hasWords ? words : cues)
      .filter(({ start, end }) => end > inside.start && start < inside.end)
      .map(({ start, end }): Range => [start, end]);
  });
}
/** What lies between the given ranges inside a longer one. */
function* between(ranges: readonly Range[], [start, end]: Range) {
  let cursor = start;
  for (const [from, to] of ranges) {
    if (to <= cursor) continue;
    if (from >= end) break;
    if (from > cursor) yield [cursor, from] as const;
    cursor = to;
  }
  if (cursor < end) yield [cursor, end] as const;
}

/** For every step how far anything else has made room for it, from 0 to 1. */
export function roomFor(speech: readonly Range[], count: number) {
  const amount = new Float32Array(count);
  for (const [start, end] of speech) {
    const until = end + DUCK_AFTER + DUCK_RETURN;
    const first = Math.max(0, Math.ceil((start - DUCK_BEFORE) / GAIN_STEP));
    const last = Math.min(count - 1, Math.floor(until / GAIN_STEP));
    for (let index = first; index <= last; index++) {
      const time = index * GAIN_STEP;
      const share =
        time < start
          ? smooth((time - start) / DUCK_BEFORE + 1)
          : smooth((until - time) / DUCK_RETURN);
      amount[index] = Math.max(amount[index], share);
    }
  }
  return amount;
}

/** One voice is brought near another, but nobody loses all expression. */
const STRENGTH = 0.8;
const MAX_CORRECTION = 10;
/** Even whispering must not turn the noise of a room into a storm. */
const MAX_BOOST = 24;
/** A cough or a "yes" says little about how loud somebody speaks. */
const CERTAIN_SECONDS = 1.6;
/** The level of a moment is that of the speech this long around it. */
const NEARBY_SECONDS = 1.5;
/** Steps on each side that soften what cuts put next to each other. */
const SOFTENED = 5;

type Windows = {
  /** Seconds covered by each window. */
  size: number;
  /** Number of the first window in the source. */
  first: number;
  levels: number[];
  /** Whether a window's middle is part of the finished clip. */
  used: boolean[];
};
function windowsOf(
  { loudness = [], duration }: Waveform,
  kept: KeptParts,
): Windows {
  const size = duration / loudness.length;
  const first = Math.floor(kept[0][0] / size);
  const levels = loudness
    .slice(first, Math.ceil(kept[kept.length - 1][1] / size))
    .map((level) => -level);
  let part = 0;
  const used = levels.map((_, index) => {
    const middle = (first + index + 0.5) * size;
    while (part < kept.length && kept[part][1] <= middle) part++;
    return part < kept.length && middle >= kept[part][0];
  });
  return { size, first, levels, used };
}

/** How loud these parts of a source are together, in LUFS. */
export function loudnessIn(waveform: Waveform, kept: KeptParts) {
  const { levels, used } = windowsOf(waveform, kept);
  return overallLoudness(levels.filter((_, index) => used[index]));
}
/** How far a voice follows a recording that is louder or quieter than usual. */
const LOUDER = 2;
const QUIETER = 6;
/** How loud another voice should be to fit into a clip, in LUFS. */
export const loudnessBeside = (
  { waveform }: Pick<Project, "waveform">,
  clip: ClipRange,
): number =>
  TARGET_LOUDNESS -
  Math.min(QUIETER, Math.max(-LOUDER, loudnessGain(waveform, clip) ?? 0));
/** How many decibels louder leveling makes a clip, if that is known. */
export function loudnessGain(
  waveform: Waveform | undefined,
  clip: ClipRange,
): number | undefined {
  const kept = keptRanges(clip);
  if (!waveform?.loudness || !kept.length) return undefined;
  const loudness = loudnessIn(waveform, kept);
  return loudness === undefined ? undefined : TARGET_LOUDNESS - loudness;
}

/**
 * For every step of a finished clip how many decibels to add, so that quiet
 * and loud speech get closer and the clip as a whole reaches the target.
 */
export function voiceLevels(
  waveform: Waveform | undefined,
  kept: KeptParts,
  speed = 1,
): Float32Array | undefined {
  if (!waveform?.loudness || !kept.length) return undefined;
  const windows = windowsOf(waveform, kept);
  const { size, first, levels, used } = windows;
  const overall = overallLoudness(levels.filter((_, index) => used[index]));
  if (overall === undefined) return undefined;
  const changes = evenOut(waveform.quiet ?? [], windows, overall);
  const reached = overallLoudness(
    levels.map((level, at) => level + changes[at]).filter((_, at) => used[at]),
  );
  const shift = TARGET_LOUDNESS - (reached ?? overall);

  const count = Math.ceil(splicedDuration(kept) / speed / GAIN_STEP) + 1;
  const steps = new Float32Array(count);
  let part = 0;
  let before = 0;
  for (let index = 0; index < count; index++) {
    const time = index * GAIN_STEP * speed;
    for (; part < kept.length - 1; part++) {
      const length = kept[part][1] - kept[part][0];
      if (time < before + length) break;
      before += length;
    }
    const place = (kept[part][0] + time - before) / size - first - 0.5;
    const at = Math.min(levels.length - 1, Math.max(0, place));
    const low = Math.floor(at);
    const high = Math.min(levels.length - 1, low + 1);
    const change = changes[low] + (changes[high] - changes[low]) * (at - low);
    steps[index] = Math.min(MAX_BOOST, change + shift);
  }
  return steps.map((_, index) => {
    const from = Math.max(0, index - SOFTENED);
    const to = Math.min(count, index + SOFTENED + 1);
    let sum = 0;
    for (let near = from; near < to; near++) sum += steps[near];
    return sum / (to - from);
  });
}

/** How far each window is moved towards the loudness of the whole clip. */
function evenOut(
  quiet: readonly Range[],
  { size, first, levels }: Windows,
  overall: number,
): number[] {
  const speaks = new Array<boolean>(levels.length).fill(false);
  const clip: Range = [first * size, (first + levels.length) * size];
  for (const [start, end] of between(quiet, clip)) {
    // A window belongs to the speech that fills at least half of it.
    const from = Math.round(start / size) - first;
    const to = Math.max(from + 1, Math.round(end / size) - first);
    speaks.fill(true, from, to);
  }
  const changes = new Array<number>(levels.length).fill(NaN);
  const reach = Math.round(NEARBY_SECONDS / size);
  for (let from = 0; from < levels.length; from++) {
    if (!speaks[from]) continue;
    let to = from;
    while (to < levels.length && speaks[to]) to++;
    const certainty = Math.min(1, ((to - from) * size) / CERTAIN_SECONDS);
    for (let at = from; at < to; at++) {
      const near = levels.slice(
        Math.max(from, at - reach),
        Math.min(to, at + reach + 1),
      );
      const power =
        near.reduce((sum, level) => sum + powerOf(level), 0) / near.length;
      changes[at] = clamp(
        (overall - loudnessOf(power)) * STRENGTH * certainty,
        MAX_CORRECTION,
      );
    }
    from = to;
  }
  // Silence leads from the level before it to the one after.
  let last = -1;
  for (let at = 0; at <= changes.length; at++) {
    if (at < changes.length && Number.isNaN(changes[at])) continue;
    const left = changes[last] ?? changes[at] ?? 0;
    const right = changes[at] ?? left;
    for (let gap = last + 1; gap < at; gap++)
      changes[gap] = left + ((right - left) * (gap - last)) / (at - last);
    last = at;
  }
  return changes;
}
