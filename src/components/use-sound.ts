"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { projectForClip } from "@/lib/appearance";
import { loadMusic, type DecodedMusic } from "@/lib/music-store";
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
  const mix = useMemo(
    () =>
      project && clip
        ? soundMix(projectForClip(project, clip), clip)
        : undefined,
    [project, clip],
  );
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
  useEffect(() => player.set(mix && { mix, music }), [player, mix, music]);
  useEffect(() => player.mute(muted), [player, muted]);

  // Leveling, and music that fits the voice, need to know how loud it is. A
  // wave shows it.
  const wanted = project && projectForClip(project, clip);
  const unknown =
    !!wanted &&
    ((!!(wanted.evenLoudness || wanted.music) && !wanted.waveform?.loudness) ||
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
  };
}
