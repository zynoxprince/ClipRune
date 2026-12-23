"use client";
import { useMemo, useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import {
  hideMoment,
  hideWords,
  moveHidden,
  showHidden,
  showWords,
  wordAt,
} from "@/lib/bleep-edits";
import {
  hiddenIn,
  hiddenInClip,
  isHidden,
  type Bleeped,
  type Hidden,
} from "@/lib/bleep-times";
import { outputTimeAt, type ClipRange } from "@/lib/cuts";
import { shorten } from "@/lib/local-suggestions";
import type { SpokenWord } from "@/lib/text-cuts";
import { formatTime } from "@/lib/transcript";
import { uid, type Bleep, type Clip, type Project } from "@/lib/types";

export type BleepTools = ReturnType<typeof useBleeps>;

/** Whoever hears a word and presses a key is this many seconds late. */
const REACTION = 0.35;
const NONE: readonly Hidden[] = [];

/** One that stays the same while its edges move. */
export const bleepKey = ({ of }: Hidden) => String(of[0]);
/** What is left out there, for whoever edits. */
export const bleepName = ({ text }: Pick<Hidden, "text">) =>
  text ? shorten(text, 60) : "A moment";

/** The words of a clip that nobody gets to hear. */
export function useBleeps({
  projectRef,
  project,
  clip,
  now,
  playing,
  onOpen,
  update,
  updateAlone,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  /** With the clip's own settings applied. */
  project?: Project | null;
  /** The selected clip. */
  clip?: Clip;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  playing: boolean;
  /** One of them is open for changes now, so nothing else should be. */
  onOpen: () => void;
  update: (changes: Partial<Project>) => boolean;
  /** The same, but as a step back for itself. */
  updateAlone: (changes: Partial<Project>) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
}) {
  /** What is open for changes. */
  const [opened, setOpened] = useState<string>();
  const { bleep, bleepList, bleeps, cues, words } = project ?? {};
  const { waveform, parts } = project ?? {};
  const { start, end, cuts, speed } = clip ?? {};
  // Most edits change nothing about that, and a long clip has many words.
  const said = useMemo(
    (): Bleeped | undefined =>
      cues && { bleep, bleepList, bleeps, cues, words, waveform, parts },
    [bleep, bleepList, bleeps, cues, words, waveform, parts],
  );
  const range = useMemo(
    (): ClipRange | undefined =>
      start === undefined || end === undefined
        ? undefined
        : { start, end, cuts, speed },
    [start, end, cuts, speed],
  );
  const hidden = useMemo(
    () => (said && range ? hiddenInClip(said, range) : NONE),
    [said, range],
  );

  function open(key?: string) {
    setOpened(key);
    if (key) onOpen();
  }
  /** The project as it is now, with the settings of the selected clip. */
  function current() {
    const project = projectRef.current;
    const now = project?.clips.find(({ id }) => id === clip?.id);
    return project && now
      ? { project: projectForClip(project, now), clip: now }
      : undefined;
  }
  function put(bleeps: readonly Bleep[], save = updateAlone) {
    return save({ bleeps: bleeps.length ? [...bleeps] : undefined });
  }
  /** What some words are, all together, from now on. */
  function press(words: readonly SpokenWord[], isLeftOut: boolean) {
    const here = current();
    if (!here) return false;
    const change = isLeftOut ? hideWords : showWords;
    return put(change(here.project, words, uid));
  }
  function show(item: Hidden) {
    const here = current();
    if (!here || !put(showHidden(here.project, item, uid))) return;
    open();
    notify(
      item.text
        ? `“${bleepName(item)}” is heard again.`
        : "That moment is heard again.",
      "Take it back",
    );
  }
  /** Leaves out what is heard at the playhead, whatever that is. */
  function hideHere(time = now()) {
    const here = current();
    if (!here) return notify("Select a clip first, then bleep words in it.");
    const { project, clip } = here;
    const next = hideMoment(project, clip, time, uid);
    if (!put(next)) return;
    const { start } = next[next.length - 1];
    open(String(start));
    notify(
      `What is heard at ${formatTime(outputTimeAt(clip, start), true)} is bleeped now.`,
      "Take it back",
    );
  }
  return {
    /** What is said, and what is left out of it. */
    said,
    range,
    hidden,
    opened,
    open,
    press,
    show,
    hideHere,
    /** It is left out at another time, or for longer. */
    move(item: Hidden, range: { start: number; end: number }, save = update) {
      const here = current();
      if (here) put(moveHidden(here.project, item, range, uid), save);
    },
    /** Leaves out the word at the playhead, or lets it be heard again. */
    toggleHere() {
      const here = current();
      if (!here) return notify("Select a clip first, then bleep words in it.");
      const { project, clip } = here;
      const time = now() - (playing ? REACTION : 0);
      const word = wordAt(project, clip, time);
      const hidden = hiddenIn(project, clip);
      if (!word) {
        const moment = hidden.find(
          ({ start, end }) => time >= start && time <= end,
        );
        return moment ? show(moment) : hideHere(time);
      }
      const isLeftOut = !isHidden(word, hidden);
      if (press([word], isLeftOut))
        notify(
          `“${bleepName(word)}” is ${isLeftOut ? "bleeped now" : "heard again"}.`,
          "Take it back",
        );
    },
  };
}
