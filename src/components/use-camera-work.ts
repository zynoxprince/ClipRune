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
import { cannotDirect, directClips } from "@/lib/direct-views";
import { cannotFollow, followFaces, type ClipSearch } from "@/lib/follow-faces";
import type { People } from "@/lib/people";
import { isPlanned } from "@/lib/planned-tracks";
import { scenesOf } from "@/lib/scenes";
import type { Screen } from "@/lib/screen";
import type { Clip, Project } from "@/lib/types";

/**
 * What can be done for a clip: keep faces in its picture, or switch between
 * the views of its split screen. Without "again" only where nobody has yet.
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
  /** What happens on its screen, if it has one next to a camera. */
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
        !cannotDirect(project, clip, true) &&
        (wish.again || !scenes?.length)
      );
    });
    const faces = project.clips.filter((clip) => {
      const wish = wishFor("faces", clip);
      const styled = projectForClip(project, clip);
      return (
        wish &&
        !cannotFollow(project, clip, true) &&
        (wish.again || !styled[movementIn(styled)]?.length)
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
      const watched = views.filter(
        (clip) => projectForClip(project!, clip).cameraAt !== undefined,
      );
      const ranges = [...faces, ...views].flatMap(momentsOf);
      if (seen.people && !people.knows(ranges)) {
        try {
          await people.look(ranges, { signal, onProgress: report("faces") });
        } catch (error) {
          const others = faces.length || watched.length < views.length;
          if (signal.aborted || others) throw error;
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
    const { project: next, directed } = directClips(framed, views, seen);
    const rest = !asked
      ? ""
      : followed < faces.length
        ? " Nobody was found in the others."
        : directed < views.length
          ? " Nothing calls for another view in the others."
          : "";
    if (next !== project) {
      const done =
        followed || directed
          ? `${describeWork(followed, directed)}${rest}`
          : "Nothing calls for another view anymore. Both are seen all the time.";
      if (update({ clips: next.clips })) notify(done, "Keep it as it was");
    } else if (asked && (followed || directed))
      notify(`${alreadyFor(views)}${rest}`);
    else if (asked && faces.length + views.length) notify(nothingFor(views));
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
      wishes.views &&
        project.clips
          .filter((clip) => !cannotDirect(project, clip, true))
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
    setSearch({
      ...aboutJob(current),
      what: "faces",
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
    /** Lets clips switch between the views of their split screen. */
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
            ? "Every clip switches between its views already. Select one of them to have that done anew."
            : "None of your clips has a split screen. Choose it in Layout first.",
        );
    },
    /** Nobody needs this for clips that are taken back. */
    takenBack(project: Project) {
      if (job.current?.before === project) stop();
    },
  };
}

const aboutJob = ({ wanted }: Job) => ({
  ids: [...wanted.keys()],
  views: [...wanted.values()].some(({ views }) => views),
});
/** What has changed, in so many clips. */
function describeWork(followed: number, directed: number) {
  const clips = (count: number) =>
    count === 1 ? "One clip" : `${count} clips`;
  const keep = `${followed === 1 ? "keeps" : "keep"} people in the picture`;
  const change = `${directed === 1 ? "switches between its" : "switch between their"} views`;
  if (!directed) return `${clips(followed)} ${keep} now.`;
  if (!followed) return `${clips(directed)} ${change} now.`;
  return followed === directed
    ? `${clips(followed)} ${keep} and ${change} now.`
    : `${clips(followed)} ${keep} now, and ${directed} ${change}.`;
}
/** Why nothing has changed, for somebody who waited for it. */
const nothingFor = ({ length }: readonly Clip[]) =>
  !length
    ? "Nobody was found in these clips. Their crop stays as it is."
    : length === 1
      ? "Nothing in this clip calls for another view. It stays as it is."
      : "Nothing in these clips calls for another view. They stay as they are.";
const alreadyFor = ({ length }: readonly Clip[]) =>
  !length
    ? "These clips keep people in the picture already."
    : length === 1
      ? "This clip switches between its views like that already."
      : "These clips switch between their views like that already.";
