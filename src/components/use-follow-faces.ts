"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { movementIn, projectForClip } from "@/lib/appearance";
import { momentsOf } from "@/lib/cuts";
import type { FaceFramingProgress } from "@/lib/face-framing-job";
import { cannotFollow, followFaces } from "@/lib/follow-faces";
import type { People } from "@/lib/people";
import type { Project } from "@/lib/types";

type Job = {
  controller: AbortController;
  /** Clips by their id, and whether they may already follow something. */
  wanted: Map<string, { again: boolean }>;
  /** The project before the change that these clips came from. */
  before?: Project;
  /** Somebody waits for this, and wants to hear about every outcome. */
  asked: boolean;
};

/**
 * Lets the crop of many clips follow faces while people go on with something
 * else. All of it is one step back.
 */
export function useFollowFaces({
  projectRef,
  people,
  update,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  /** Who is in the attached video; absent without one. */
  people?: People;
  /** Resolves to whether the project took the change. */
  update: (changes: Partial<Project>) => boolean;
  notify: (message: string, undoLabel?: string) => void;
}) {
  const [search, setSearch] = useState<{
    ids: readonly string[];
    progress: FaceFramingProgress;
  }>();
  const job = useRef<Job | null>(null);
  const stop = useCallback(() => {
    job.current?.controller.abort();
    job.current = null;
    setSearch(undefined);
  }, []);
  // Another video or project has other people in it.
  useEffect(() => stop, [people, stop]);

  /** The clips of a job as they are now, if they can follow anybody. */
  function clipsOf({ wanted }: Job, project: Project) {
    return project.clips.filter((clip) => {
      const wish = wanted.get(clip.id);
      const styled = projectForClip(project, clip);
      return (
        wish &&
        !cannotFollow(project, clip, true) &&
        (wish.again || !styled[movementIn(styled)]?.length)
      );
    });
  }

  async function run(current: Job, people: People) {
    const { signal } = current.controller;
    for (;;) {
      // Clips can change, go away or join in while others are looked at.
      const project = projectRef.current;
      const clips = project ? clipsOf(current, project) : [];
      const ranges = clips.flatMap(momentsOf);
      if (!people.knows(ranges)) {
        await people.look(ranges, {
          signal,
          onProgress: (progress) =>
            setSearch({ ids: [...current.wanted.keys()], progress }),
        });
        continue;
      }
      signal.throwIfAborted();
      job.current = null;
      if (project && clips.length) finish(current, project, clips, people);
      return;
    }
  }

  function finish(
    { asked }: Job,
    project: Project,
    clips: Project["clips"],
    people: People,
  ) {
    const { project: next, followed } = followFaces(project, clips, people);
    const rest =
      asked && followed < clips.length
        ? " Nobody was found in the others."
        : "";
    if (!followed) {
      if (asked)
        notify("Nobody was found in these clips. Their crop stays as it is.");
    } else if (next === project) {
      if (asked)
        notify(`These clips keep people in the picture already.${rest}`);
    } else if (update({ clips: next.clips }))
      notify(
        `${followed === 1 ? "One clip keeps" : `${followed} clips keep`} people in the picture now.${rest}`,
        "Keep it as it was",
      );
  }

  /**
   * Starts right away, or adds these clips to the ones that are looked at.
   * Returns false if there is nothing to follow.
   */
  function follow(
    ids: readonly string[],
    {
      again = false,
      before,
    }: {
      /** Also clips that follow something already. Asked for by hand. */
      again?: boolean;
      before?: Project;
    } = {},
  ): boolean {
    const project = projectRef.current;
    if (!people || !project) return false;
    const running = job.current;
    const current: Job = running ?? {
      controller: new AbortController(),
      wanted: new Map(),
      before,
      asked: false,
    };
    for (const id of ids)
      current.wanted.set(id, {
        again: again || !!current.wanted.get(id)?.again,
      });
    current.asked ||= again;
    if (running) return true;
    const clips = clipsOf(current, project);
    if (!clips.length) {
      if (again)
        notify("No clip leaves anything out, so there is nothing to follow.");
      return false;
    }
    if (
      !again &&
      people.knows(clips.flatMap(momentsOf)) &&
      !followFaces(project, clips, people).followed
    )
      return false;
    job.current = current;
    setSearch({
      ids: [...ids],
      progress: { stage: "loading", done: 0, total: 0 },
    });
    const { signal } = current.controller;
    void run(current, people)
      .catch((error: unknown) => {
        if (!signal.aborted)
          notify(
            error instanceof Error
              ? error.message
              : "Faces could not be looked for in this video.",
          );
      })
      .finally(() => {
        if (signal.aborted) return;
        if (job.current === current) job.current = null;
        setSearch(undefined);
      });
    return true;
  }

  /** Nobody needs faces for clips that are taken back. */
  function takenBack(project: Project) {
    if (job.current?.before === project) stop();
  }

  return {
    /** What is going on, and for which clips. */
    search,
    follow,
    stop,
    takenBack,
  };
}
