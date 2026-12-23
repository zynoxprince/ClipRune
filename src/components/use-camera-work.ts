"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { movementIn, projectForClip } from "@/lib/appearance";
import { describeOutcome } from "@/lib/camera-work";
import { momentsOf } from "@/lib/cuts";
import {
  cannotDirect,
  directAsked,
  hasTwoViews,
  neededFor,
} from "@/lib/direct-views";
import { cannotFollow, followFaces, type ClipSearch } from "@/lib/follow-faces";
import type { People } from "@/lib/people";
import { isPlanned } from "@/lib/planned-tracks";
import { scenesOf } from "@/lib/scenes";
import type { Screen } from "@/lib/screen";
import { hasScreen } from "@/lib/screen-recordings";
import type { Clip, Project } from "@/lib/types";

/**
 * What can be done for a clip: keep faces in its picture, or let it change what
 * it shows by itself. Without "again" only where nobody has yet.
 */
type Wish = { again: boolean };
type Wishes = { faces?: Wish; views?: Wish };
type Job = {
  controller: AbortController;
  /** Clips by their id. */
  wanted: Map<string, Wishes>;
  /** The project before the change that these clips came from. */
  before?: Project;
  /** Somebody waits for this, and wants to hear about every outcome. */
  asked: boolean;
};

/**
 * Lets the picture of many clips follow what happens in it while people go on
 * with something else. All of it is one step back.
 */
export function useCameraWork({
  projectRef,
  people,
  screen,
  update,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  /** Who is in the attached video; absent without one. */
  people?: People;
  /** What happens in it, or on its screen if it has one next to a camera. */
  screen?: Screen;
  /** Resolves to whether the project took the change. */
  update: (changes: Partial<Project>) => boolean;
  notify: (message: string, undoLabel?: string) => void;
}) {
  const [search, setSearch] = useState<
    ClipSearch & { ids: readonly string[]; views: boolean }
  >();
  const job = useRef<Job | null>(null);
  const stop = useCallback(() => {
    job.current?.controller.abort();
    job.current = null;
    setSearch(undefined);
  }, []);
  // Another video or project has other people in it.
  useEffect(() => stop, [people, screen, stop]);

  /** The clips of a job as they are now, by what can be done for them. */
  function clipsOf({ wanted }: Job, project: Project) {
    const wishFor = (kind: keyof Wishes, clip: Clip) =>
      wanted.get(clip.id)?.[kind];
    const views = project.clips.filter((clip) => {
      const wish = wishFor("views", clip);
      const scenes = scenesOf(projectForClip(project, clip));
      return (
        wish &&
        canDirect(project, clip, wish) &&
        (wish.again || !scenes?.length)
      );
    });
    const faces = project.clips.filter((clip) => {
      const wish = wishFor("faces", clip);
      const styled = projectForClip(project, clip);
      return (
        wish &&
        !cannotFollow(project, clip, true) &&
        // Faces on a screen are part of what somebody shows.
        (wish.again ||
          !(project.screenOnly || styled[movementIn(styled)]?.length))
      );
    });
    return { faces, views };
  }

  async function run(current: Job, people: People) {
    const { signal } = current.controller;
    /** A screen can be watched even if nobody can look for faces. */
    let seen: { people?: People; screen?: Screen } = { people, screen };
    const report =
      (what: ClipSearch["what"]) => (progress: ClipSearch["progress"]) =>
        setSearch({ ...aboutJob(current), what, progress });
    for (;;) {
      // Clips can change, go away or join in while others are looked at.
      const project = projectRef.current;
      const { faces, views } = project
        ? clipsOf(current, project)
        : { faces: [], views: [] };
      const needs = (clip: Clip) => neededFor(projectForClip(project!, clip));
      const watched = views.filter((clip) => needs(clip).screen);
      const met = views.filter((clip) => needs(clip).people);
      const ranges = [...faces, ...met].flatMap(momentsOf);
      if (seen.people && !people.knows(ranges)) {
        try {
          await people.look(ranges, { signal, onProgress: report("faces") });
        } catch (error) {
          const others = met.some((clip) => !watched.includes(clip));
          if (signal.aborted || faces.length || others) throw error;
          seen = { screen };
        }
        continue;
      }
      const shown = watched.map(momentsOf);
      if (screen && !screen.knows(shown)) {
        await screen.look(shown, { signal, onProgress: report("screen") });
        continue;
      }
      signal.throwIfAborted();
      job.current = null;
      if (project) finish(current, project, { faces, views }, seen);
      return;
    }
  }

  function finish(
    { asked }: Job,
    project: Project,
    { faces, views }: { faces: Clip[]; views: Clip[] },
    seen: { people?: People; screen?: Screen },
  ) {
    const { project: framed, followed } = seen.people
      ? followFaces(project, faces, seen.people)
      : { project, followed: 0 };
    const { project: next, ...counts } = directAsked(framed, views, seen);
    const split = views.filter((clip) =>
      hasTwoViews(projectForClip(project, clip)),
    ).length;
    const changed = next !== project;
    const said = describeOutcome(
      {
        ...{ faces: faces.length, followed },
        ...{ split, alone: views.length - split },
        ...counts,
      },
      { changed, asked },
    );
    if (!changed) return said && notify(said);
    if (update(next)) notify(said!, "Keep it as it was");
  }

  /**
   * Starts right away, or adds these clips to the ones that are looked at.
   * Returns false if there is nothing to do.
   */
  function start(
    ids: readonly string[],
    wishes: Wishes,
    before?: Project,
  ): boolean {
    const project = projectRef.current;
    if (!people || !project) return false;
    const asked = !!wishes.faces?.again || !!wishes.views?.again;
    const running = job.current;
    const current: Job = running ?? {
      controller: new AbortController(),
      wanted: new Map(),
      before,
      asked: false,
    };
    const haveViews = new Set(
      project.clips
        .filter(
          (clip) => wishes.views && canDirect(project, clip, wishes.views),
        )
        .map(({ id }) => id),
    );
    for (const id of ids) {
      const known = current.wanted.get(id) ?? {};
      const wanted = haveViews.has(id)
        ? wishes
        : { ...wishes, views: undefined };
      const both = (kind: keyof Wishes): Wish | undefined =>
        (wanted[kind] ?? known[kind]) && {
          again: !!wanted[kind]?.again || !!known[kind]?.again,
        };
      current.wanted.set(id, { faces: both("faces"), views: both("views") });
    }
    current.asked ||= asked;
    if (running) return true;
    const { faces, views } = clipsOf(current, project);
    if (!faces.length && !views.length) {
      if (wishes.faces?.again)
        notify("No clip leaves anything out, so there is nothing to follow.");
      return false;
    }
    if (
      !asked &&
      !views.length &&
      people.knows(faces.flatMap(momentsOf)) &&
      !followFaces(project, faces, people).followed
    )
      return false;
    job.current = current;
    const needsPeople = (clip: Clip) =>
      neededFor(projectForClip(project, clip)).people;
    setSearch({
      ...aboutJob(current),
      what: faces.length || views.some(needsPeople) ? "faces" : "screen",
      progress: { stage: "loading", done: 0, total: 0 },
    });
    const { signal } = current.controller;
    void run(current, people)
      .catch((error: unknown) => {
        if (!signal.aborted)
          notify(
            error instanceof Error
              ? error.message
              : "This video could not be looked at.",
          );
      })
      .finally(() => {
        if (signal.aborted) return;
        if (job.current === current) job.current = null;
        setSearch(undefined);
      });
    return true;
  }

  return {
    /** What is going on, and for which clips. */
    search,
    stop,
    /** Lets clips follow faces, also those that follow something already. */
    follow: (ids: readonly string[]) => start(ids, { faces: { again: true } }),
    /** Follows faces and switches views, wherever nobody has done it yet. */
    assist: (
      ids: readonly string[],
      { faces, views }: { faces: boolean; views: boolean },
      before?: Project,
    ) =>
      (faces || views) &&
      start(
        ids,
        {
          ...(faces && { faces: { again: false } }),
          ...(views && { views: { again: false } }),
        },
        before,
      ),
    /**
     * Lets clips switch between the views of their split screen, or zoom in
     * where something happens.
     */
    direct(ids: readonly string[]) {
      const project = projectRef.current;
      if (!project || ids.length < 2)
        return void start(ids, { views: { again: true } });
      const able = project.clips.filter(
        (clip) => ids.includes(clip.id) && !cannotDirect(project, clip, true),
      );
      // Among many clips, those that somebody has worked on stay as they are.
      const free = able.filter((clip) => {
        const scenes = scenesOf(projectForClip(project, clip));
        return !scenes?.length || isPlanned(scenes);
      });
      if (free.length)
        start(
          free.map(({ id }) => id),
          { views: { again: true } },
        );
      else
        notify(
          able.length
            ? "What is seen when was chosen in every clip already. Select one of them to have that done anew."
            : (cannotDirect(project, clipOf(project, ids[0]), true) ??
                "There is no clip to do this in."),
        );
    },
    /** Nobody needs this for clips that are taken back. */
    takenBack(project: Project) {
      if (job.current?.before === project) stop();
    },
  };
}

const clipOf = ({ clips }: Project, id: string) =>
  clips.find((clip) => clip.id === id);
/**
 * Whether what a clip shows can change by itself. A video that nobody has
 * called a screen could be anything, so somebody has to ask for it.
 */
function canDirect(project: Project, clip: Clip, { again }: Wish): boolean {
  if (cannotDirect(project, clip, true)) return false;
  return (
    again || hasScreen(project) || hasTwoViews(projectForClip(project, clip))
  );
}

const aboutJob = ({ wanted }: Job) => ({
  ids: [...wanted.keys()],
  views: [...wanted.values()].some(({ views }) => views),
});
