import { clipIn, shownLanguage } from "./clip-languages";
import {
  heardIn,
  outputClock,
  outputDuration,
  outputTimeAt,
  sourceClock,
  type ClipRange,
} from "./cuts";
import { cutawaysIn, secondsOnScreen } from "./cutaways";
import type { AnySound, FilmSound } from "./effect-sounds";
import { GLIDE_SECONDS } from "./scene-motion";
import { scenesOf } from "./scenes";
import { HAPPENINGS } from "./sound-settings";
import { visibleTexts } from "./text-overlays";
import { isTyped, typingSeconds } from "./text-render";
import { shotsOf } from "./transitions";
import type { Clip, ClipSound, Happening, Project, SoundChoice } from "./types";

/** A sound that is heard at some moment of a finished clip. */
export type HeardSound<Sound = AnySound> = {
  sound: Sound;
  /** When its peak is there, in seconds since the clip began. */
  time: number;
  /** How loud it is, where 1 is as usual. */
  gain: number;
  /** It ends after so many seconds, if it is not over sooner. */
  seconds?: number;
};
/** What happens in the picture that can have a sound, best with its settings. */
type Pictured = Partial<Project> & Pick<Project, "cues">;
type Heard = ClipRange & Pick<Clip, "texts" | "sounds" | "translated">;
type ClipSounds = HeardSound<SoundChoice>[];

/** In the order in which they are heard, or nothing for an empty list. */
export const sortSounds = (sounds: readonly ClipSound[]) =>
  sounds.length ? [...sounds].sort((a, b) => a.time - b.time) : undefined;
/** The sounds that somebody has put into a clip and that are heard in it. */
export function soundsIn(clip: Heard): ClipSound[] {
  const isHeard = heardIn(clip);
  return (clip.sounds ?? []).filter(({ time }) =>
    isHeard({ start: time, end: time + 0.001 }),
  );
}

/** Nothing comes in a moment that has just begun. */
const BEGINNING = 0.15;
/** Two at once would only be noise, so the more important one is heard. */
const APART = 0.25;
/** Emoji come often, and must not get on anybody's nerves. */
const EMOJI_APART = 1;

/** All sounds of a finished clip, in the order in which they are heard. */
export function clipSounds(project: Pictured, clip: Heard): ClipSounds {
  const own = heardSounds(clip);
  return inOrder([...own, ...addedSounds(project, clip, own)]);
}
const inOrder = (sounds: ClipSounds) => sounds.sort((a, b) => a.time - b.time);
function heardSounds(clip: Heard): ClipSounds {
  const clock = outputClock(clip);
  return soundsIn(clip).map(({ sound, time, volume = 100, seconds }) => ({
    sound,
    time: clock(time),
    gain: volume / 100,
    ...(seconds && { seconds }),
  }));
}
/** The sounds that come by themselves, in the same way. */
export function addedSounds(
  project: Pictured,
  clip: Heard,
  own = heardSounds(clip),
): (HeardSound<SoundChoice> & { happening: Happening })[] {
  if (!project.soundFor?.length) return [];
  const clock = outputClock(clip);
  const end = outputDuration(clip);
  const added: ReturnType<typeof addedSounds> = [];
  // Those that matter most come first, and keep others away from them.
  for (const happening of HAPPENINGS)
    if (project.soundFor.includes(happening))
      for (const sound of soundsFor[happening](project, clip, clock)) {
        const apart = happening === "emoji" ? EMOJI_APART : APART;
        const isNear = ({ time }: HeardSound) =>
          Math.abs(time - sound.time) < apart;
        if (
          sound.time >= BEGINNING &&
          sound.time < end &&
          ![...own, ...added].some(isNear)
        )
          added.push({ ...sound, happening });
      }
  return added.sort((a, b) => a.time - b.time);
}

/** So much is heard of a video that stays for longer, in seconds. */
export const LONGEST_FILM_SOUND = 300;
/** Shorter than this, a video is not even seen for a whole picture. */
const LEAST_FILM_SOUND = 0.02;
/** What is heard of the videos that are seen over a clip, in their order. */
export const filmSounds = (
  { broll }: Pick<Partial<Project>, "broll">,
  clip: ClipRange,
): HeardSound<FilmSound>[] =>
  cutawaysIn(broll, clip).flatMap((item) => {
    const { id, prompt: name, film } = item;
    if (!film?.volume) return [];
    const { from = 0, seconds: until, volume } = film;
    const stays = Math.min(secondsOnScreen(clip, item), LONGEST_FILM_SOUND);
    // Whoever moves it around does not change what is heard of it.
    const seconds = Math.round(stays * 1000) / 1000;
    if (seconds < LEAST_FILM_SOUND) return [];
    return [
      {
        sound: { id, name, film: { from, until, seconds } },
        time: outputTimeAt(clip, item.start),
        gain: (volume / 100) ** 2,
      },
    ];
  });

/** The same ones, for somebody who wants to change them one by one. */
export function asOwnSounds(
  added: readonly HeardSound<SoundChoice>[],
  clip: ClipRange,
  newId: (index: number) => string,
): ClipSound[] {
  const at = sourceClock(clip);
  return added.map(({ sound, time, gain, seconds }, index) => ({
    id: newId(index),
    time: at(time),
    sound,
    ...(gain !== 1 && { volume: Math.round(gain * 100) }),
    ...(seconds && { seconds }),
  }));
}

type Clock = (time: number) => number;
const soundsFor: Record<
  Happening,
  (project: Pictured, clip: Heard, clock: Clock) => ClipSounds
> = {
  jumps: ({ parts, transition }, clip, clock) =>
    shotsOf(clip, parts)
      .slice(1)
      .map(({ start }) => ({
        sound: transition === "slide" ? "swish" : "whoosh",
        time: clock(start),
        gain: 1,
      })),
  views(project, clip, clock) {
    const isHeard = heardIn(clip);
    // On their way, views are fastest in the middle.
    const later = project.splitChange === "cut" ? 0 : GLIDE_SECONDS / 2;
    return (scenesOf(project) ?? [])
      .filter(
        ({ time }) =>
          time > clip.start && isHeard({ start: time, end: time + 0.001 }),
      )
      .map(({ time }) => ({
        sound: "swish",
        time: clock(time) + later,
        gain: 0.8,
      }));
  },
  pictures: ({ broll }, clip, clock) =>
    cutawaysIn(broll, clip)
      .filter(heardIn(clip))
      .map(({ start }) => ({
        sound: "swish",
        time: clock(start) + 0.05,
        gain: 1,
      })),
  texts: (project, clip, clock) =>
    visibleTexts(clipIn(clip, shownLanguage(project)))
      .filter(({ text }) => text.trim())
      .map((item) => {
        const time = clock(item.start);
        return isTyped(item)
          ? {
              sound: "typing",
              time,
              gain: 1,
              seconds: typingSeconds(item.text, clock(item.end) - time),
            }
          : { sound: "pop", time, gain: 1 };
      }),
  emoji({ captionEmoji, captionStyle, cues }, clip, clock) {
    if (!captionEmoji || captionStyle === "none") return [];
    const isHeard = heardIn(clip);
    return cues
      .filter((cue) => cue.emoji && isHeard(cue))
      .map(({ start }) => ({ sound: "pop", time: clock(start), gain: 0.7 }));
  },
};
