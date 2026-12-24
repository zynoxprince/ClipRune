import type { HeardSound } from "./clip-sounds";
import {
  extentOf,
  isFilmSound,
  soundKey,
  type AnySound,
  type MadeSound,
} from "./effect-sounds";
import type { LoadedSound, LoadedSounds } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";

/** What ClipRune has made already. It is the same for every clip. */
const effects = new Map<MadeSound, Promise<LoadedSound>>();

/** Where the files of videos are, and until when somebody waits for them. */
export type FilmSource = { projectId: string; signal: AbortSignal };

/** Rejects if somebody's own sound is not on this device. */
export function loadSound(
  sound: AnySound,
  source?: FilmSource,
): Promise<LoadedSound> {
  if (isFilmSound(sound))
    return import("./film-sound").then(({ loadFilmSound }) => {
      if (!source) throw new NoAudioError();
      return loadFilmSound(sound, source);
    });
  if (typeof sound !== "string")
    return import("./music-store").then(({ loadOwnSound }) =>
      loadOwnSound(sound),
    );
  let effect = effects.get(sound);
  if (!effect) {
    const { lead, every } = extentOf(sound);
    effect = import("./synthesizer").then(({ synthesize }) => ({
      planes: synthesize(sound),
      lead,
      every,
    }));
    effects.set(sound, effect);
    // A failure may be over by the next time somebody asks.
    effect.catch(() => effects.delete(sound));
  }
  return effect;
}

/** Everything that is heard over a clip. */
export async function loadSounds(
  list: readonly HeardSound[],
  source?: FilmSource,
): Promise<LoadedSounds> {
  const loaded = new Map<string, LoadedSound>();
  const choices = new Map(list.map(({ sound }) => [soundKey(sound), sound]));
  await Promise.all(
    [...choices].map(async ([key, sound]) => {
      try {
        loaded.set(key, await loadSound(sound, source));
      } catch (cause) {
        if (!isFilmSound(sound)) throw cause;
        source?.signal.throwIfAborted();
        // A video without any sound is only seen, or not even that.
        if (cause instanceof NoAudioError) return;
        throw new Error(
          `The sound of the B-roll video “${sound.name}” cannot be read here. Turn its own sound off, or save the video as an H.264 MP4 file and choose it again.`,
          { cause },
        );
      }
    }),
  );
  return loaded;
}
