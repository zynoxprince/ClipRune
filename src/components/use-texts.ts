"use client";
import { useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { copyToClips, newText, sortTexts } from "@/lib/text-overlays";
import { isSticker } from "@/lib/text-render";
import { uid, type Clip, type Project, type TextOverlay } from "@/lib/types";

export type TextTools = ReturnType<typeof useTexts>;

/** Stands for the title of the clip where a text can be opened. */
export const TITLE = "title";

/** Words and emoji that somebody puts on the picture of a clip. */
export function useTexts({
  projectRef,
  clipId,
  now,
  update,
  notify,
  onAdded,
}: {
  projectRef: RefObject<Project | null>;
  /** The selected clip. */
  clipId?: string;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  update: (changes: Partial<Project>) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
  onAdded: (item: TextOverlay, clip: Clip) => void;
}) {
  /** What is open for changes. The title is, too, if it is not a text. */
  const [opened, setOpened] = useState<string>();
  /** Whether its words are about to be written, and not only its look. */
  const [writing, setWriting] = useState(false);

  /** The clip as it is now, together with its texts. */
  function current() {
    const project = projectRef.current;
    const clip = project?.clips.find(({ id }) => id === clipId);
    return project && clip
      ? { project, clip, texts: clip.texts ?? [] }
      : undefined;
  }
  function put(texts: readonly TextOverlay[], save = update) {
    const here = current();
    if (!here) return false;
    return save({
      clips: here.project.clips.map((clip) =>
        clip.id === clipId ? { ...clip, texts: sortTexts(texts) } : clip,
      ),
    });
  }
  function open(id?: string) {
    setOpened(id);
    setWriting(false);
  }
  /** From here on, what is in the field is somebody's own. */
  const settle = () => setWriting(false);
  function write(id: string) {
    setOpened(id);
    setWriting(true);
  }

  /** The text whose look is used again, so that all of them go together. */
  function example(project: Project, texts: readonly TextOverlay[]) {
    const words = texts.filter(({ text }) => !isSticker(text));
    const time = now();
    return (
      words.find(({ id }) => id === opened) ??
      words.findLast(({ start }) => start <= time) ??
      words[0] ??
      project.clips
        .flatMap((clip) => clip.texts ?? [])
        .findLast(({ text }) => !isSticker(text))
    );
  }
  function add(text?: string) {
    const here = current();
    if (!here) return notify("Select a clip first, then add text to it.");
    const { project, clip, texts } = here;
    if (texts.length >= PROJECT_LIMITS.textsPerClip)
      return notify(
        `A clip can hold up to ${PROJECT_LIMITS.textsPerClip} texts. Remove some before adding more.`,
      );
    const item = newText(projectForClip(project, clip), clip, now(), {
      id: uid(),
      text,
      like: example(project, texts),
    });
    if (!put([...texts, item])) return;
    setOpened(item.id);
    setWriting(!isSticker(item.text));
    onAdded(item, clip);
  }
  const change = (id: string, changes: Partial<TextOverlay>) =>
    put(
      (current()?.texts ?? []).map((item) =>
        item.id === id ? { ...item, ...changes } : item,
      ),
    );
  function remove(id: string) {
    const texts = current()?.texts ?? [];
    if (!put(texts.filter((item) => item.id !== id))) return;
    open(undefined);
    notify("Removed the text.", "Bring it back");
  }
  function copyToAll(item: TextOverlay) {
    const here = current();
    if (!here) return;
    const { project, clip } = here;
    const { clips, count } = copyToClips(
      item,
      clip,
      project.clips,
      PROJECT_LIMITS.textsPerClip,
      uid,
    );
    if (!count)
      return notify("Every other clip has this text, or is too short for it.");
    if (update({ clips }))
      notify(
        count === 1
          ? "One more clip has this text now."
          : `${count} more clips have this text now.`,
        "Take it back",
      );
  }
  return {
    opened,
    writing,
    open,
    write,
    settle,
    add,
    put,
    change,
    remove,
    copyToAll,
  };
}
