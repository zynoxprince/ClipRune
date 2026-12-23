"use client";
import { useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import { pointBefore } from "@/lib/crop-motion";
import { outputClock, sourceClock } from "@/lib/cuts";
import {
  comparedWithUsual,
  zoomFrom,
  zoomFromAt,
  type FrameMoment,
} from "@/lib/reframe";
import {
  LEAST_SCENE,
  moveScene,
  sceneAt,
  scenesOf,
  showFrom,
  withoutScene,
  type Stretch,
  type View,
} from "@/lib/scenes";
import { isLone, isOwn } from "@/lib/split-view";
import type { Clip, Project, Scene, VisualSettings } from "@/lib/types";

export type SceneTools = ReturnType<typeof useScenes>;

/** Something in the preview that somebody points at, in shares of the frame. */
export type Pointed = Pick<FrameMoment, "panel"> & {
  time: number;
  point: { x: number; y: number };
};

/** Decides what the selected clip shows when, and how close. */
export function useScenes({
  projectRef,
  clipId,
  now,
  seek,
  save,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  /** The selected clip. */
  clipId?: string;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  seek: (time: number) => void;
  /** Stores them for this clip, as a step of its own. */
  save: (scenes: Scene[]) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
}) {
  /** The time of the change that somebody has clicked. */
  const [opened, setOpened] = useState<number>();

  /** The selected clip as it is now. */
  function current() {
    const project = projectRef.current;
    const clip = project?.clips.find(({ id }) => id === clipId);
    if (!project || !clip)
      return void notify("Select a clip first, then choose what it shows.");
    if (project.demo)
      return void notify(
        "The sample is always seen the same way. Import a video to zoom in or to split the screen.",
      );
    const styled = projectForClip(project, clip);
    return { clip, project: styled, scenes: scenesOf(styled) ?? [] };
  }
  /** The moment from which something else is seen, if there is any left. */
  function moment({ start, end }: Clip) {
    const time = now();
    if (time < start) {
      seek(start);
      return start;
    }
    if (time <= end - LEAST_SCENE) return time;
    notify("The clip ends here. Go to where something else should be seen.");
  }
  /** Shows both views from the playhead on, or only one of them. */
  function show(only?: View) {
    const here = current();
    if (here && here.project.frameMode !== "split")
      return notify(
        "Choose the split screen in Layout first. Then 1, 2 and 3 switch between its views.",
      );
    const time = here && moment(here.clip);
    if (time === undefined) return;
    const next = showFrom(here!.scenes, time, only, here!.clip);
    if (!alike(next, here!.scenes)) save(next);
  }
  /** Looks closer from the playhead on, or as usual again. */
  function zoom() {
    const here = current();
    const time = here && moment(here.clip);
    if (time === undefined) return;
    const { project, clip, scenes } = here!;
    const scene = sceneAt(scenes, time);
    const usual = !isOwn(scene) || comparedWithUsual(project, scene) === "same";
    save(
      usual
        ? scenesFrom(zoomFrom(project, time, clip))
        : usualFrom(here!, time),
    );
  }
  /** Looks closer at what somebody points at, or as usual again. */
  function zoomAt({ time, panel, point }: Pointed) {
    const here = current();
    if (!here) return;
    const { project, clip, scenes } = here;
    if (time < clip.start || time > clip.end - LEAST_SCENE)
      return notify("The selected clip does not play here.");
    const scene = sceneAt(scenes, time);
    const closer =
      isOwn(scene) &&
      (isLone(scene) || scene.closer === panel) &&
      comparedWithUsual(project, scene) === "closer";
    const next = closer
      ? usualFrom(here, time)
      : scenesFrom(zoomFromAt(project, { time, clip, panel }, point, clip));
    if (save(next))
      notify(
        closer
          ? "Zoomed out from here on."
          : "Zoomed in from here on. Do that again to zoom out.",
        "Take it back",
      );
  }
  function remove(index: number) {
    const here = current();
    if (here && save(withoutScene(here.scenes, index)))
      notify("What was seen before goes on here.", "Bring it back");
  }
  /** Lets a change happen at the playhead instead of before. */
  function beginHere(index: number) {
    const here = current();
    if (here) save(moveScene(here.scenes, index, now(), here.clip));
  }
  /** Goes to where something is seen, and marks the change it begins with. */
  function open({ start, index }: Stretch) {
    const here = current();
    if (!here) return;
    setOpened(index === undefined ? undefined : here.scenes[index]?.time);
    // A cut can begin right there. Nothing is seen before it begins.
    const seen = sourceClock(here.clip)(outputClock(here.clip)(start));
    seek(Math.max(start, seen));
  }
  /** Stores what was dragged. The change that moved stays marked. */
  function put(scenes: Scene[], index: number) {
    if (save(scenes)) setOpened(scenes[index]?.time);
  }
  return {
    show,
    zoom,
    zoomAt,
    remove,
    beginHere,
    open,
    put,
    /** The change that is marked, as long as the playhead stays with it. */
    openedAt: (scenes: readonly Scene[] = [], time: number) => {
      const index = pointBefore(scenes, time);
      return opened !== undefined && scenes[index]?.time === opened
        ? index
        : undefined;
    },
  };
}

const scenesFrom = (changes: Partial<VisualSettings>) =>
  changes.splitScenes ?? changes.cropScenes ?? [];
/** The same scenes, but with everything as usual from a moment on. */
const usualFrom = (
  {
    project,
    clip,
    scenes,
  }: { project: Project; clip: Clip; scenes: readonly Scene[] },
  time: number,
) =>
  showFrom(
    scenes,
    time,
    // One of both views is still the only one.
    project.frameMode === "split" ? sceneAt(scenes, time)?.only : undefined,
    clip,
  );
const alike = (a: readonly Scene[], b: readonly Scene[]) =>
  JSON.stringify(a) === JSON.stringify(b);
