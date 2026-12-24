"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { projectForClip } from "@/lib/appearance";
import { wantsPauses } from "@/lib/bleep-times";
import type { HeardSound } from "@/lib/clip-sounds";
import { isFilmSound, soundKey, type AnySound } from "@/lib/effect-sounds";
import type { LoadedSound, LoadedSounds } from "@/lib/mix-audio";
import { loadMusic, type DecodedMusic } from "@/lib/music-store";
import type { Noise } from "@/lib/noise-remover";
import { isMissing, onPictureChange } from "@/lib/picture-registry";
import { loadSound } from "@/lib/sound-library";
import { soundMix } from "@/lib/sound-mix";
import { createSoundPlayer, type SoundPlayer } from "@/lib/sound-player";
import type { Clip, Project } from "@/lib/types";
import { lacksLevels } from "@/lib/wave-settings";
import type { Listening } from "./use-listening";
import type { MusicLibrary } from "./use-music";

export function useSoundPlayer(): SoundPlayer {
  const [player] = useState(createSoundPlayer);
  useEffect(() => () => player.close(), [player]);
  return player;
}

/** Gives the player what the selected clip needs to sound like its export. */
export function useSound({
  player,
  project,
  clip,
  muted,
  media,
  listening: { start, busy },
  blocked,
  library,
}: {
  player: SoundPlayer;
  project: Project | null;
  clip?: Clip;
  muted: boolean;
  media?: Blob;
  listening: Listening;
  /** Something else reads the video right now. */
  blocked: boolean;
  library: MusicLibrary;
}) {
  const { mix, guesses } = useMemo(() => {
    if (!project || !clip) return {};
    const styled = projectForClip(project, clip);
    const mix = soundMix(styled, clip);
    return { mix, guesses: !!mix?.hidden && wantsPauses(styled, clip) };
  }, [project, clip]);
  const choice = mix?.music?.choice;
  const id = choice?.id;
  const track = library.tracks?.find((track) => track.id === id);
  const [loaded, setLoaded] = useState<{
    id: string;
    music?: DecodedMusic;
    error?: string;
  }>();
  const added = track?.addedAt;
  const name = track?.name;
  useEffect(() => {
    if (!id || !name || !added) return;
    let current = true;
    loadMusic({ id, name }).then(
      (music) => current && setLoaded({ id, music }),
      (error: Error) => current && setLoaded({ id, error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [id, name, added]);
  const music = loaded?.id === id && track ? loaded?.music : undefined;
  const noise = useNoise(
    mix?.noise ? media : undefined,
    clip,
    project?.duration,
  );
  const { sounds, problems } = useLoadedSounds(
    mix?.sounds?.list,
    library,
    project?.id,
  );
  useEffect(
    () => player.set(mix && { mix, music, noise, sounds }),
    [player, mix, music, noise, sounds],
  );
  useEffect(() => player.mute(muted), [player, muted]);

  // Leveling, and music or sounds that fit the voice, need to know how loud it
  // is. A wave shows it. Words that nobody has timed are not said in a pause.
  const wanted = project && projectForClip(project, clip);
  const unknown =
    !!wanted &&
    ((!!(wanted.evenLoudness || wanted.music || mix?.sounds) &&
      !wanted.waveform?.loudness) ||
      guesses ||
      lacksLevels(wanted));
  const ready = !!media && unknown && !busy && !blocked;
  const asked = useRef<Blob | undefined>(undefined);
  const listen = useRef(start);
  useEffect(() => {
    listen.current = start;
  });
  useEffect(() => {
    // Once for every video: what did not work will not work right after.
    if (!ready || asked.current === media) return;
    asked.current = media;
    void listen.current();
  }, [ready, media]);

  return {
    /** The chosen track was removed, or never was on this device. */
    missing: !!id && !!library.tracks && !track,
    error: loaded?.id === id ? loaded?.error : undefined,
    /** Why some of the sounds in the clip cannot be heard, by their ids. */
    problems,
  };
}

/** Somebody who trims a clip is not done with every step. */
const SETTLED_MS = 200;

const NONE: readonly HeardSound[] = [];
const idOf = (sound: AnySound) =>
  typeof sound === "string" ? sound : sound.id;
/** Everything that is heard over a clip. What cannot be loaded is left out. */
function useLoadedSounds(
  list = NONE,
  { sounds: files }: MusicLibrary,
  projectId?: string,
): { sounds?: LoadedSounds; problems: ReadonlyMap<string, string> } {
  const [loaded, setLoaded] = useState<ReturnType<typeof useLoadedSounds>>({
    problems: new Map(),
  });
  /** The videos over the clip that are not on this device. */
  const missing = useSyncExternalStore(
    onPictureChange,
    () =>
      list
        .filter(({ sound }) => isFilmSound(sound) && isMissing(sound.id))
        .map(({ sound }) => idOf(sound))
        .join(),
    () => "",
  );
  // Edits make new lists all the time, mostly of what is there already.
  const wanted = useMemo(() => {
    const choices = new Map(list.map(({ sound }) => [soundKey(sound), sound]));
    return JSON.stringify(
      [...choices.values()].map((sound) => [
        sound,
        // A file that somebody has added again is a new one.
        isFilmSound(sound)
          ? missing.split(",").includes(sound.id)
          : files?.find(({ id }) => id === idOf(sound))?.addedAt,
      ]),
    );
  }, [list, files, missing]);
  /** Videos take a moment to read, so what is known of them stays for now. */
  const last = useRef<{
    projectId?: string;
    sounds: Map<string, LoadedSound>;
    problems: Map<string, string>;
  }>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const source = projectId ? { projectId, signal } : undefined;
    const before =
      last.current?.projectId === projectId ? last.current : undefined;
    const sounds = new Map<string, LoadedSound>();
    const problems = new Map<string, string>();
    const load = async (some: readonly AnySound[]) => {
      await Promise.all(
        some.map(async (sound) => {
          const id = idOf(sound);
          try {
            sounds.set(soundKey(sound), await loadSound(sound, source));
            problems.delete(id);
          } catch (error) {
            problems.set(id, (error as Error).message);
          }
        }),
      );
      if (signal.aborted) return;
      last.current = { projectId, sounds, problems };
      setLoaded({ sounds: new Map(sounds), problems: new Map(problems) });
    };
    const quick: AnySound[] = [];
    const films: AnySound[] = [];
    for (const [sound, state] of JSON.parse(wanted) as [AnySound, unknown][]) {
      if (!isFilmSound(sound)) {
        quick.push(sound);
        continue;
      }
      const key = soundKey(sound);
      const isGone = state === true;
      const known = isGone ? undefined : before?.sounds.get(key);
      if (known) sounds.set(key, known);
      else films.push(sound);
      const problem = before?.problems.get(sound.id);
      if (problem) problems.set(sound.id, problem);
    }
    // Until then, those from before go on.
    void load(quick);
    const timer = setTimeout(() => films.length && load(films), SETTLED_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, projectId]);
  return loaded;
}

/** The noise at the start of a clip, for a preview that removes it at once. */
function useNoise(media?: Blob, clip?: Clip, duration = 0): Noise | undefined {
  const [measured, setMeasured] = useState<{ media: Blob; noise?: Noise }>();
  useEffect(() => {
    if (!media || !clip) return;
    const controller = new AbortController();
    const { signal } = controller;
    const measure = async () => {
      const { noiseOfClip } = await import("@/lib/clip-noise");
      const noise = await noiseOfClip(media, clip, { duration, signal });
      setMeasured((last) =>
        last?.media === media && last.noise === noise ? last : { media, noise },
      );
    };
    const timer = setTimeout(() => {
      // Without it, the preview finds out by itself while it plays.
      measure().catch(() => {});
    }, SETTLED_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [media, clip, duration]);
  return measured?.media === media ? measured?.noise : undefined;
}
