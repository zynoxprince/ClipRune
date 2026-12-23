import type { Happening, SoundSettings } from "./types";

/** Settings that say how a clip sounds. All others are about its picture. */
export const SOUND_KEYS = [
  "volume",
  "evenLoudness",
  "mono",
  "noise",
  "fadeIn",
  "fadeOut",
  "music",
  "musicVolume",
  "musicDucking",
  "musicStart",
  "soundFor",
  "soundVolume",
  "bleep",
  "bleepList",
  "bleepSound",
  "bleepShown",
] as const satisfies readonly (keyof SoundSettings)[];

/** Everything that can have a sound, and what matters most first. */
export const HAPPENINGS = [
  "jumps",
  "views",
  "pictures",
  "texts",
  "emoji",
] as const satisfies readonly Happening[];

/** The same list with or without one of them. */
export const soundsFor = (
  soundFor: readonly Happening[] = [],
  happening: Happening,
  isOn: boolean,
): Happening[] =>
  HAPPENINGS.filter((other) =>
    other === happening ? isOn : soundFor.includes(other),
  );
