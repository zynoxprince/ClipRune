import type { MusicChoice, SoundChoice } from "./types";

/** What a sound is good for, which is how people look for one. */
export type EffectGroup = "move" | "notice" | "react";

/**
 * Sounds that come with ClipRune. Their peak is the moment, in seconds since
 * they began, at which something happens in the picture. Some can go on for as
 * long as somebody likes: they begin again every so many seconds.
 */
export const EFFECTS = [
  { id: "whoosh", name: "Whoosh", group: "move", seconds: 0.9, peak: 0.42 },
  { id: "swish", name: "Swish", group: "move", seconds: 0.36, peak: 0.17 },
  { id: "riser", name: "Riser", group: "move", seconds: 2.4, peak: 2 },
  { id: "drumroll", name: "Drum roll", group: "move", seconds: 3.6, peak: 1.9 },
  { id: "boom", name: "Boom", group: "move", seconds: 1.9, peak: 0 },
  { id: "glitch", name: "Glitch", group: "move", seconds: 0.42, peak: 0 },
  { id: "pop", name: "Pop", group: "notice", seconds: 0.16, peak: 0 },
  { id: "click", name: "Click", group: "notice", seconds: 0.2, peak: 0 },
  { id: "ding", name: "Ding", group: "notice", seconds: 2, peak: 0 },
  { id: "sparkle", name: "Sparkle", group: "notice", seconds: 1.6, peak: 0 },
  { id: "camera", name: "Camera", group: "notice", seconds: 0.4, peak: 0 },
  {
    id: "typing",
    name: "Typing",
    group: "notice",
    seconds: 1.5,
    peak: 0,
    every: 1.5,
  },
  {
    id: "clock",
    name: "Clock",
    group: "notice",
    seconds: 3.1,
    peak: 0,
    every: 3,
  },
  { id: "correct", name: "Correct", group: "react", seconds: 1.3, peak: 0 },
  { id: "wrong", name: "Wrong", group: "react", seconds: 0.8, peak: 0 },
  { id: "cash", name: "Cash", group: "react", seconds: 1.7, peak: 0.17 },
  { id: "rimshot", name: "Rimshot", group: "react", seconds: 2.3, peak: 0 },
  { id: "applause", name: "Applause", group: "react", seconds: 3.6, peak: 0 },
  { id: "trombone", name: "Trombone", group: "react", seconds: 3.2, peak: 0 },
  {
    id: "crickets",
    name: "Crickets",
    group: "react",
    seconds: 3.4,
    peak: 0,
    every: 3.15,
  },
  {
    id: "heartbeat",
    name: "Heartbeat",
    group: "react",
    seconds: 2.5,
    peak: 0,
    every: 2.58,
  },
] as const satisfies readonly Effect[];
type Effect = {
  id: string;
  name: string;
  group: EffectGroup;
  seconds: number;
  peak: number;
  every?: number;
};
export type EffectId = (typeof EFFECTS)[number]["id"];

/** What is heard instead of words that nobody gets to hear. */
const BEEP = {
  id: "beep",
  name: "Beep",
  group: "react",
  // One leaves while the next one comes, so nobody hears that it is another.
  seconds: 1.005,
  peak: 0,
  every: 1,
} as const satisfies Effect;
/** Everything that ClipRune can make. */
export type MadeSound = EffectId | typeof BEEP.id;
/** The own sound of a video that is seen over a clip, under the id of that. */
export type FilmSound = MusicChoice & {
  film: {
    /** Where in its file it begins, in seconds. */
    from: number;
    /** Length of the file, after which it starts over. */
    until: number;
    /** How long it is heard. */
    seconds: number;
  };
};
export type AnySound = SoundChoice | MadeSound | FilmSound;
export const isFilmSound = (sound: AnySound): sound is FilmSound =>
  typeof sound === "object" && "film" in sound;

const effectOf = (sound: MadeSound): Effect =>
  [...EFFECTS, BEEP].find(({ id }) => id === sound)!;
export const soundName = (sound: AnySound): string =>
  typeof sound === "string" ? effectOf(sound).name : sound.name;
/** Names what is heard, among all sounds that there are. */
export const soundKey = (sound: AnySound): string =>
  typeof sound === "string"
    ? sound
    : isFilmSound(sound)
      ? [sound.id, sound.film.from, sound.film.seconds].join()
      : sound.id;

export type Extent = {
  /** How long it is. */
  seconds: number;
  /** How much of that is over when its moment comes. */
  lead: number;
  /** When it begins again, if it can go on. */
  every?: number;
};
/** One of somebody's own begins at its moment. */
export const extentOf = (
  sound: AnySound,
  own: readonly { id: string; from: number; to: number }[] = [],
): Extent => {
  if (typeof sound === "string") {
    const { seconds, peak: lead, every } = effectOf(sound);
    return { seconds, lead, ...(every && { every }) };
  }
  const file = own.find(({ id }) => id === sound.id);
  return { seconds: file ? file.to - file.from : 1, lead: 0 };
};
