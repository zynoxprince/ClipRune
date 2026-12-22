"use client";
import { useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import { pointBefore } from "@/lib/crop-motion";
import { outputClock, sourceClock } from "@/lib/cuts";
import { isCloser, loneSceneAt, zoomFrom } from "@/lib/reframe";
import {
  LEAST_SCENE,
  moveScene,
  showFrom,
  withoutScene,
  type Stretch,
  type View,
} from "@/lib/scenes";
import type { Clip, Project, SplitScene } from "@/lib/types";

export type SceneTools = ReturnType<typeof useScenes>;

/** Decides which views of a split screen the selected clip shows when. */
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
  save: (scenes: SplitScene[]) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
}) {
  /** The time of the change that somebody has clicked. */
  const [opened, setOpened] = useState<number>();

  /** The selected clip as it is now, if it has two views. */
  function current() {
    const project = projectRef.current;
    const clip = project?.clips.find(({ id }) => id === clipId);
    if (!project || !clip)
      return void notify("Select a clip first, then choose what it shows.");
    if (project.demo)
      return void notify(
        "The sample has only one view. Import a video to split the screen.",
      );
    const styled = projectForClip(project, clip);
    if (styled.frameMode !== "split")
      return void notify(
        "Choose the split screen in Layout first. Then 1, 2 and 3 switch between its views.",
      );
    return { clip, project: styled, scenes: styled.splitScenes ?? [] };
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
    const time = here && moment(here.clip);
    if (time === undefined) return;
    const next = showFrom(here!.scenes, time, only, here!.clip);
    if (!alike(next, here!.scenes)) save(next);
  }
  /** Looks closer at the only view from the playhead on, or as usual again. */
  function zoom() {
    const here = current();
    const time = here && moment(here.clip);
    if (time === undefined) return;
    const { project, clip, scenes } = here!;
    const scene = loneSceneAt(project, time);
    if (!scene)
      return notify("Show only one of both views first, then look closer.");
    save(
      isCloser(project, scene)
        ? showFrom(scenes, time, scene.only, clip)
        : zoomFrom(project, scene, time, clip).splitScenes!,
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
  function put(scenes: SplitScene[], index: number) {
    if (save(scenes)) setOpened(scenes[index]?.time);
  }
  return {
    show,
    zoom,
    remove,
    beginHere,
    open,
    put,
    /** The change that is marked, as long as the playhead stays with it. */
    openedAt: (scenes: readonly SplitScene[] = [], time: number) => {
      const index = pointBefore(scenes, time);
      return opened !== undefined && scenes[index]?.time === opened
        ? index
        : undefined;
    },
  };
}

const alike = (a: readonly SplitScene[], b: readonly SplitScene[]) =>
  JSON.stringify(a) === JSON.stringify(b);
