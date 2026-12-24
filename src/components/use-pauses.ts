"use client";
import { useState, type RefObject } from "react";
import { DEFAULT_MAX_PAUSE, tightenedCuts } from "@/lib/cuts";
import type { Clip, Project } from "@/lib/types";
import type { Listening } from "./use-listening";

/**
 * Shortens the pauses of a clip that nobody knows yet, once ClipRune has heard
 * them. That can take minutes, so other work on the clip goes on meanwhile.
 */
export function usePauses({
  projectRef,
  listening,
  update,
}: {
  projectRef: RefObject<Project | null>;
  listening: Pick<Listening, "start">;
  update: (changes: Partial<Project>) => boolean | void;
}) {
  const [waiting, setWaiting] = useState<readonly string[]>([]);
  async function shorten(id: string) {
    setWaiting((ids) => [...ids, id]);
    const waveform = await listening.start();
    setWaiting((ids) => ids.filter((other) => other !== id));
    const project = projectRef.current;
    if (!project || !waveform?.quiet) return;
    const tightened = (clip: Clip): Clip => {
      const { fillers = false, maxPause = DEFAULT_MAX_PAUSE } =
        clip.tighten ?? {};
      const tighten = { fillers, pauses: true, maxPause };
      const cuts = tightenedCuts(clip, { ...project, waveform }, tighten);
      return { ...clip, tighten, cuts };
    };
    // It may have other edges and cuts by now, or be gone.
    if (project.clips.some((clip) => clip.id === id))
      update({
        clips: project.clips.map((clip) =>
          clip.id === id ? tightened(clip) : clip,
        ),
      });
  }
  return {
    /** Whether the pauses of a clip become shorter as soon as that works. */
    isWaiting: (id?: string) => !!id && waiting.includes(id),
    shorten: (id: string) => void shorten(id),
  };
}
