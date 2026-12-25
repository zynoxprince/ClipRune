"use client";
import { useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import { chapterTexts } from "@/lib/chapter-texts";
import {
  clipIn,
  shownLanguage,
  withoutLostWords,
  withWords,
} from "@/lib/clip-languages";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  bigBehind,
  copyToClips,
  newText,
  sortTexts,
} from "@/lib/text-overlays";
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

  /** The clip as it is now, and the language in which somebody sees it. */
  function current() {
    const project = projectRef.current;
    const clip = project?.clips.find(({ id }) => id === clipId);
    if (!project || !clip) return;
    const language = shownLanguage(project, clip);
    return { project, clip, language, texts: clip.texts ?? [] };
  }
  function change(change: (clip: Clip) => Clip, save = update) {
    const clips = projectRef.current?.clips.map((clip) =>
      clip.id === clipId ? change(clip) : clip,
    );
    return !!clips && !!current() && save({ clips });
  }
  /** Its texts with the words that somebody wrote first. */
  const put = (texts: readonly TextOverlay[], save = update) =>
    change(
      (clip) => withoutLostWords({ ...clip, texts: sortTexts(texts) }),
      save,
    );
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
  function add(text?: string, isBehind = false) {
    const here = current();
    if (!here) return notify("Select a clip first, then add text to it.");
    const { project, clip, language, texts } = here;
    if (texts.length >= PROJECT_LIMITS.textsPerClip)
      return notify(
        `A clip can hold up to ${PROJECT_LIMITS.textsPerClip} texts. Remove some before adding more.`,
      );
    const seen = clipIn(clip, language);
    const usual = newText(projectForClip(project, clip), seen, now(), {
      id: uid(),
      text,
      like: example(project, seen.texts ?? []),
    });
    const item = isBehind ? bigBehind(usual) : usual;
    // Emoji are the same in every language, and words are not.
    const isShared = !language || isSticker(item.text);
    const added = change((clip) => {
      const own = isShared ? item : { ...item, text: "" };
      const next = { ...clip, texts: sortTexts([...texts, own]) };
      const words = { texts: { [item.id]: item.text } };
      return isShared ? next : withWords(next, words, language);
    });
    if (!added) return;
    setOpened(item.id);
    setWriting(!isSticker(item.text));
    onAdded(item, clip);
  }
  /** Writes what each chapter is about on the picture, where it begins. */
  function addChapters() {
    const here = current();
    if (!here) return;
    const { project, clip, texts } = here;
    const titles = chapterTexts(
      projectForClip(project, clip),
      clip,
      uid,
      example(project, texts),
    );
    if (!titles.length)
      return notify("The titles of the chapters are on the picture already.");
    if (texts.length + titles.length > PROJECT_LIMITS.textsPerClip)
      return notify(
        `A clip can hold up to ${PROJECT_LIMITS.textsPerClip} texts, and these would be too many.`,
      );
    if (!put([...texts, ...titles])) return;
    open(titles[0].id);
    onAdded(titles[0], clip);
    notify(
      titles.length === 1
        ? "One chapter has its title on the picture now."
        : `${titles.length} chapters have their titles on the picture now.`,
      "Take them off",
    );
  }
  /** Everything about a text but its words, which is alike in all languages. */
  const alter = (id: string, changes: Partial<TextOverlay>) =>
    put(
      (current()?.texts ?? []).map((item) =>
        item.id === id ? { ...item, ...changes, text: item.text } : item,
      ),
    );
  /** What it says in the language in which somebody sees it. */
  const say = (id: string, text: string) =>
    change((clip) =>
      withWords(clip, { texts: { [id]: text } }, current()?.language),
    );
  function remove(id: string) {
    const texts = current()?.texts ?? [];
    if (!put(texts.filter((item) => item.id !== id))) return;
    open(undefined);
    notify("Removed the text.", "Bring it back");
  }
  function copyToAll(id: string) {
    const here = current();
    const item = here?.texts.find((item) => item.id === id);
    if (!here || !item) return;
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
    addChapters,
    put,
    change: alter,
    say,
    remove,
    copyToAll,
  };
}
