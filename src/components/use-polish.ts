"use client";
import { useState, type RefObject } from "react";
import { knowsPauses } from "@/lib/cuts";
import { describeFinish, finishClips, POLISH } from "@/lib/finish-clips";
import type { Project } from "@/lib/types";
import type { Listening } from "./use-listening";

/** Makes clips ready to post with one click, and one step back. */
export function usePolish({
  projectRef,
  media,
  attaching,
  listening,
  blocked,
  update,
  follow,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  media?: Blob;
  /** The video is on its way, and half of the work needs its sound. */
  attaching: boolean;
  listening: Listening;
  /** Something else reads the video right now. */
  blocked: boolean;
  /** Resolves to whether the project took the change. */
  update: (changes: Partial<Project>) => boolean;
  /** Lets clips follow faces. Resolves to whether there is anything to do. */
  follow: (ids: readonly string[], before?: Project) => boolean;
  notify: (message: string, undoLabel?: string) => void;
}) {
  const [waiting, setWaiting] = useState(false);

  async function polish(ids?: readonly string[]) {
    const id = projectRef.current?.id;
    if (!projectRef.current || waiting) return;
    if (attaching) {
      notify("The sound is not ready yet. Polish again in a moment.");
      return;
    }
    // Pauses can only be cut, and noise only be noticed, once somebody listened.
    const { waveform } = projectRef.current;
    const heard = knowsPauses(projectRef.current) && !!waveform?.loudness;
    if (media && !blocked && !heard) {
      setWaiting(true);
      await listening.start();
      setWaiting(false);
    }
    const current = projectRef.current;
    if (current?.id !== id) return;
    const wanted = ids ?? current.clips.map((clip) => clip.id);
    const chosen = current.clips
      .filter((clip) => wanted.includes(clip.id))
      .map((clip) => clip.id);
    const next = finishClips(current, chosen, {
      ...POLISH,
      keywords: current.cues.length > 0,
      loudness: !current.demo && (!!media || !!current.waveform?.loudness),
    });
    const done = describeFinish(current, next, chosen);
    if (done && !update(next)) return;
    // Faces take longer to find, and are a step of their own.
    const follows = follow(chosen, done ? current : undefined);
    const many = chosen.length > 1;
    if (done)
      notify(
        `${many ? `Polished ${chosen.length} clips` : "Polished"}: ${done}.`,
        "Take it back",
      );
    else if (!follows)
      notify(
        many
          ? "These clips are polished already."
          : "This clip is polished already.",
      );
  }
  return {
    /** What is happening before the clips can be polished, if anything. */
    waiting: waiting
      ? `Listening for pauses… ${Math.round(listening.share * 100)}%`
      : attaching
        ? "Getting the sound ready…"
        : undefined,
    polish,
  };
}
