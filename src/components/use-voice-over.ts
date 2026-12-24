"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { keptSeconds } from "@/lib/cuts";
import { listenToClip, type HeardClip } from "@/lib/listen";
import type { VoiceOver } from "@/lib/overdub";
import { loudnessBeside } from "@/lib/sound-mix";
import type { SoundPlayer } from "@/lib/sound-player";
import { heardOver } from "@/lib/talked-over";
import type { Clip, Project } from "@/lib/types";
import { createVoicePlayer, stagedVoice } from "@/lib/voice-stage";

export type VoicePreview = ReturnType<typeof useVoicePreview>;

/** Lets somebody hear a voice over a clip before it is in the video. */
export function useVoicePreview(
  player: SoundPlayer,
  project: Project | null,
  clip?: Clip,
) {
  const [{ player: over, setVoice, watch }] = useState(() =>
    createVoicePlayer(player),
  );
  const [draft, setDraft] = useState<VoiceOver>();
  const { staged, ...heard } = useMemo(() => {
    if (!project || !clip || !draft) return { project, clip };
    const talkedOver = heardOver(project, clip, draft);
    return {
      project: talkedOver,
      clip: talkedOver.clips.find(({ id }) => id === clip.id),
      staged: stagedVoice(project, clip, draft),
    };
  }, [project, clip, draft]);
  useEffect(() => setVoice(staged), [setVoice, staged]);
  return {
    /** Plays everything, with the voice on top of it. */
    player: over,
    /** What the clip is like with the voice, or as it is without one. */
    heard,
    setDraft,
    /** Tells somebody which moment of the clip is seen, while it plays. */
    watch,
  };
}

/** Seconds of a clip that are heard so soon that nobody notices. */
const SHORT = 120;
/** What a clip sounds like while nobody talks over it, as soon as it is known. */
export function useClipSound(
  { waveform, duration }: Pick<Project, "waveform" | "duration">,
  clip: Clip,
  media: Blob,
  /** This device has something more important to do. */
  isBusy: boolean,
) {
  const [heard, setHeard] = useState<HeardClip>();
  const listening = useRef<Promise<HeardClip | undefined>>(undefined);
  const isKnown = !!waveform?.loudness;
  const waits = isBusy && keptSeconds(clip) > SHORT;
  const wants = !isKnown && !heard && !waits;
  useEffect(() => {
    if (!wants) return;
    const controller = new AbortController();
    const { signal } = controller;
    // A video without any sound is as good as one that nobody can read.
    listening.current = listenToClip(media, clip, { duration, signal }).then(
      (heard) => {
        setHeard(heard);
        return heard;
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [wants, media, clip, duration]);
  const sound = useMemo(
    () => (isKnown ? { waveform, range: clip } : heard),
    [isKnown, waveform, clip, heard],
  );
  const besides = (sound?: HeardClip) =>
    sound && loudnessBeside(sound, sound.range);
  return {
    sound,
    /** How loud a voice has to be to fit in, in LUFS. */
    loudness: besides(sound),
    /** The same for whoever has to know it. */
    findOut: async () => besides(sound ?? (await listening.current)),
  };
}
