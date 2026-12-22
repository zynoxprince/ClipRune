"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { momentsOf } from "@/lib/cuts";
import type { FramingPlan } from "@/lib/face-framing";
import type { FaceFramingProgress } from "@/lib/face-framing-job";
import { cannotFollow, framedAlike, framingFor } from "@/lib/follow-faces";
import type { People } from "@/lib/people";
import type { Clip, CropKeyframe, Project } from "@/lib/types";

/** The clip that a framing is suggested for, as it was then. */
type Target = { project: Project; clip: Clip; people: People };
type Session = {
  target: Target;
  busy: boolean;
  progress: FaceFramingProgress;
  plan?: FramingPlan;
  error?: string;
};

/** Suggests a framing for one clip, to look at before it is applied. */
export function useFaceFraming({
  project,
  clip,
  people,
  onDismiss,
  onNotice,
  onApply,
}: {
  project: Project | null;
  /** The selected clip. */
  clip?: Clip;
  /** Who is in the attached video; absent without one. */
  people?: People;
  onDismiss: () => void;
  onNotice: (message: string) => void;
  onApply: (clipId: string, points: CropKeyframe[]) => void;
}) {
  const [session, setSession] = useState<Session>();
  const held = useRef<{ target: Target; controller: AbortController } | null>(
    null,
  );
  const stop = useCallback(() => {
    held.current?.controller.abort();
    held.current = null;
    setSession(undefined);
    onDismiss();
  }, [onDismiss]);
  useEffect(() => () => held.current?.controller.abort(), []);

  useEffect(() => {
    const target = held.current?.target;
    if (
      !target ||
      (project &&
        clip &&
        people === target.people &&
        framedAlike({ project, clip }, target))
    )
      return;
    // The suggestion belongs to a clip that does not look like this anymore.
    stop();
    onNotice(
      "The source, selected clip, or framing changed. Suggest framing again to use the latest settings.",
    );
  }, [project, clip, people, onNotice, stop]);

  async function start() {
    if (session?.busy || !project) return;
    const reason = cannotFollow(project, clip, !!people);
    if (reason) onNotice(reason);
    if (reason || !clip || !people) return;
    const target = { project, clip, people };
    const controller = new AbortController();
    held.current = { target, controller };
    const { signal } = controller;
    setSession({
      target,
      busy: true,
      progress: { stage: "loading", done: 0, total: 0 },
    });
    const show = (changes: Partial<Session>) => {
      if (!signal.aborted)
        setSession((session) => session && { ...session, ...changes });
    };
    try {
      await people.look(momentsOf(clip), {
        signal,
        onProgress: (progress) => show({ progress }),
      });
      const plan = framingFor(project, clip, people);
      if (!plan)
        throw new Error("There is too much going on in this clip to follow.");
      show({ busy: false, plan });
    } catch (error) {
      show({
        busy: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not suggest face framing. Try another clip.",
      });
    }
  }

  function apply() {
    if (!session || session.busy || !session.plan?.points.length) return;
    try {
      onApply(session.target.clip.id, session.plan.points);
      stop();
    } catch (error) {
      setSession({
        ...session,
        error:
          error instanceof Error
            ? error.message
            : "Could not apply these focus points.",
      });
    }
  }

  return { session, start, stop, apply };
}
