import type { HeardSound } from "./clip-sounds";
import { extentOf, soundKey, type EffectId } from "./effect-sounds";
import type { LoadedSound, LoadedSounds } from "./mix-audio";
import type { SoundChoice } from "./types";

/** What ClipRune has made already. It is the same for every clip. */
const effects = new Map<EffectId, Promise<LoadedSound>>();

/** Rejects if somebody's own sound is not on this device. */
export function loadSound(sound: SoundChoice): Promise<LoadedSound> {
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
): Promise<LoadedSounds> {
  const choices = new Map(list.map(({ sound }) => [soundKey(sound), sound]));
  return new Map(
    await Promise.all(
      [...choices].map(
        async ([key, sound]) => [key, await loadSound(sound)] as const,
      ),
    ),
  );
}
