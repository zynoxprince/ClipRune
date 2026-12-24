"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  asChapters,
  beginningNear,
  chaptersOf,
  moveChapter,
  nameOfChapter,
  readChapterRows,
  renameChapter,
  withChapter,
  withoutChapter,
  type Mark,
} from "@/lib/chapters";
import { missingTool } from "@/lib/connection";
import { formatTime } from "@/lib/transcript";
import type { Chapter, Project } from "@/lib/types";
import { counted } from "./join-list";

export type ChapterTools = ReturnType<typeof useChapters>;
/** Who finds them: this device, or an AI model. */
type Way = "device" | "ai";

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Writing chapters failed.";
/** Lets the page show that something goes on, before that keeps it busy. */
const shown = () => new Promise<void>((resolve) => setTimeout(resolve, 40));
const without = (chapters: Chapter[]) => ({
  // A project without any is like one that never had some.
  chapters: chapters.length ? chapters : undefined,
});

/** The chapters of a project: found, written, or put there by hand. */
export function useChapters({
  projectRef,
  projectId,
  apiKey,
  model,
  now,
  update,
  updateAlone,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  projectId?: string;
  apiKey: string;
  model: string;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  /** Typing goes on in the same step. */
  update: (changes: Partial<Project>) => boolean;
  updateAlone: (changes: Partial<Project>) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
}) {
  const [busy, setBusy] = useState<Way>();
  /** The one whose title somebody wants to type now. */
  const [typing, setTyping] = useState<string>();
  const running = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
    },
    [projectId],
  );

  /** Takes the place of all chapters that there are. */
  function put(marks: readonly Mark[], message: string) {
    const had = projectRef.current?.chapters?.length;
    if (updateAlone({ chapters: asChapters(marks) }))
      notify(message, had ? "Bring the old ones back" : "Take them out");
  }
  async function search(way: Way, project: Project, signal: AbortSignal) {
    if (way === "device") {
      const { findChapters } = await import("@/lib/find-chapters").catch(() => {
        throw new Error(missingTool("What finds chapters"));
      });
      await shown();
      return { chapters: findChapters(project), problem: undefined };
    }
    const { writeChapters } = await import("@/lib/write-chapters").catch(() => {
      throw new Error(missingTool("What asks for chapters"));
    });
    return writeChapters({ project, key: apiKey, model, signal });
  }
  async function find(way: Way) {
    const opened = projectRef.current;
    if (!opened || running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setBusy(way);
    try {
      const { chapters, problem } = await search(way, opened, signal);
      if (signal.aborted || projectRef.current?.id !== opened.id) return;
      if (!chapters.length)
        return notify("There are no words here to find chapters in.");
      const count = counted(chapters.length, "chapter");
      if (problem !== undefined)
        put(chapters, `Wrote ${count}, then stopped. ${messageOf(problem)}`);
      else if (way === "ai")
        put(chapters, `Wrote ${count}. Read them before you publish.`);
      else if (chapters.length === 1)
        put(
          chapters,
          "It sounds like one topic all the way. Add a chapter wherever something else begins.",
        );
      else put(chapters, `Found ${count}, right on your device.`);
    } catch (error) {
      if (!signal.aborted) notify(messageOf(error));
    } finally {
      // Another project may have begun to look for its own.
      if (!running.current || running.current === controller) {
        running.current = null;
        setBusy(undefined);
      }
    }
  }

  /**
   * Begins one at a moment, or with the words at the playhead. It is called
   * after what is said there, as long as nothing else is called like that.
   */
  async function add(at?: number): Promise<Chapter | undefined> {
    const opened = projectRef.current;
    if (!opened) return;
    const time = at ?? beginningNear(opened.cues, now());
    // Without these tools, it has a number until somebody gives it a title.
    const tools = await import("@/lib/find-chapters").catch(() => undefined);
    const project = projectRef.current;
    if (project?.id !== opened.id) return;
    const others = chaptersOf(project);
    const title = tools?.titleAt(
      project,
      time,
      others.map((chapter) => chapter.time),
    );
    const isTaken = others.some((chapter) => chapter.title === title);
    const { chapters, added } = withChapter(project, {
      time,
      title: isTaken ? "" : (title ?? ""),
    });
    if (!added) {
      notify(
        chapters.some((chapter) => Math.abs(chapter.time - time) < 1)
          ? "A chapter begins here already."
          : "Nothing else can begin here, it is the end.",
      );
      return;
    }
    if (!updateAlone({ chapters })) return;
    const name = nameOfChapter(added.title, chapters.indexOf(added));
    notify(
      `“${name}” begins at ${formatTime(added.time, true)}.`,
      "Take it out",
    );
    return added;
  }

  return {
    /** Set while they are looked for. */
    busy,
    canUseAi: !!apiKey,
    typing,
    find: (way: Way) => void find(way),
    stop: () => running.current?.abort(),
    add: (at?: number) => void add(at),
    /** Adds one, and lets somebody type what it is about. */
    write: () => void add().then((added) => added && setTyping(added.id)),
    /** Lets somebody change a title that is there. */
    open: setTyping,
    /** The cursor is in that title. */
    settle: () => setTyping(undefined),
    /** Uses a list that somebody has; false if there are no times in it. */
    read(text: string): boolean {
      const { duration } = projectRef.current ?? { duration: 0 };
      const marks = readChapterRows(text, duration);
      if (marks.length)
        put(marks, `Added ${counted(marks.length, "chapter")} from your list.`);
      return !!marks.length;
    },
    rename(id: string, title: string) {
      const project = projectRef.current;
      // Titles are one row, wherever they were copied from.
      const row = title.replace(/\s*\n\s*/gu, " ");
      if (project) update({ chapters: renameChapter(project, id, row) });
    },
    /** Lets one begin with the words at the playhead. */
    beginHere(id: string) {
      const project = projectRef.current;
      if (!project) return;
      const time = beginningNear(project.cues, now());
      const before = chaptersOf(project).find((chapter) => chapter.id === id);
      const chapters = moveChapter(project, id, time);
      const isThere = chapters.some(
        (chapter) => chapter.id === id && chapter.time === time,
      );
      if (!isThere || before?.time === time)
        return notify(
          "Move the playhead to where it should begin, between the chapters around it.",
        );
      updateAlone({ chapters });
    },
    remove(id: string) {
      const project = projectRef.current;
      if (!project) return;
      const chapters = chaptersOf(project);
      const index = chapters.findIndex((chapter) => chapter.id === id);
      if (index < 0 || !updateAlone(without(withoutChapter(project, id))))
        return;
      const name = nameOfChapter(chapters[index].title, index);
      notify(`Removed the chapter “${name}”.`, "Bring it back");
    },
    removeAll() {
      const count = projectRef.current?.chapters?.length ?? 0;
      if (count && updateAlone(without([])))
        notify(`Removed ${counted(count, "chapter")}.`, "Bring them back");
    },
  };
}
