"use client";
import { useState, type RefObject } from "react";
import { projectForClip } from "@/lib/appearance";
import { addedSounds, asOwnSounds, sortSounds } from "@/lib/clip-sounds";
import { outputTimeAt } from "@/lib/cuts";
import { extentOf, soundKey, soundName } from "@/lib/effect-sounds";
import { lasting } from "@/lib/mix-audio";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  copySound,
  momentBefore,
  momentNear,
  withFile,
} from "@/lib/sound-edits";
import { loadSound } from "@/lib/sound-library";
import { soundLevel } from "@/lib/sound-mix";
import type { SoundPlayer } from "@/lib/sound-player";
import { formatTime } from "@/lib/transcript";
import {
  uid,
  type ClipSound,
  type Project,
  type SoundChoice,
} from "@/lib/types";
import type { MusicLibrary } from "./use-music";

export type SoundEffectTools = ReturnType<typeof useSounds>;

/** At least this far apart, the same sound is there twice. */
const SAME = 0.05;
const TOO_MANY = `A clip can hold up to ${PROJECT_LIMITS.soundsPerClip} sounds. Remove some before adding more.`;

/** Sounds that somebody puts at moments of a clip. */
export function useSounds({
  projectRef,
  clipId,
  now,
  playing,
  player,
  library,
  update,
  notify,
}: {
  projectRef: RefObject<Project | null>;
  /** The selected clip. */
  clipId?: string;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  playing: boolean;
  player: SoundPlayer;
  library: MusicLibrary;
  update: (changes: Partial<Project>) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
}) {
  /** What is open for changes. */
  const [opened, setOpened] = useState<string>();
  /** Whether somebody looks for it, and has not only put it there. */
  const [wanted, setWanted] = useState(false);
  /** What was used last, for whoever wants the same again. */
  const [last, setLast] = useState<SoundChoice>("whoosh");

  /** The clip as it is now, together with its sounds. */
  function current() {
    const project = projectRef.current;
    const clip = project?.clips.find(({ id }) => id === clipId);
    return project && clip
      ? { project, clip, sounds: clip.sounds ?? [] }
      : undefined;
  }
  function put(sounds: readonly ClipSound[], save = update) {
    const here = current();
    if (!here) return false;
    return save({
      clips: here.project.clips.map((clip) =>
        clip.id === clipId ? { ...clip, sounds: sortSounds(sounds) } : clip,
      ),
    });
  }
  function open(id?: string) {
    setOpened(id);
    setWanted(!!id);
  }
  /** Plays a sound by itself, as it is in the clip. */
  function hear(
    sound: SoundChoice,
    { volume = 100, seconds }: Partial<ClipSound> = {},
  ) {
    const here = current();
    const level = here
      ? soundLevel(projectForClip(here.project, here.clip), here.clip)
      : 1;
    const loading = loadSound(sound).then((loaded) =>
      seconds ? lasting(loaded, seconds) : loaded,
    );
    player
      .hear(loading, (level * volume) / 100)
      .catch((error: Error) => notify(error.message));
  }
  function add(sound = last) {
    const here = current();
    if (!here) return notify("Select a clip first, then add sounds to it.");
    const { clip, sounds } = here;
    const time = momentNear(clip, now());
    const name = soundName(sound);
    setLast(sound);
    // Whoever plays the clip hears it in there.
    if (!playing) hear(sound);
    const same = sounds.find(
      (item) =>
        soundKey(item.sound) === soundKey(sound) &&
        Math.abs(item.time - time) < SAME,
    );
    if (same) {
      setOpened(same.id);
      return notify(`“${name}” is heard here already.`);
    }
    if (sounds.length >= PROJECT_LIMITS.soundsPerClip) return notify(TOO_MANY);
    const item: ClipSound = { id: uid(), time, sound };
    if (!put([...sounds, item])) return;
    setOpened(item.id);
    setWanted(false);
    notify(
      `“${name}” is heard at ${formatTime(outputTimeAt(clip, time), true)}.`,
      "Take it out",
    );
  }
  const change = (id: string, changes: Partial<ClipSound>) =>
    put(
      (current()?.sounds ?? []).map((item) =>
        item.id === id ? { ...item, ...changes } : item,
      ),
    );
  return {
    opened,
    wanted,
    last,
    open,
    hear,
    add,
    put,
    change,
    moveHere(item: ClipSound) {
      const clip = current()?.clip;
      const time = clip && momentNear(clip, now());
      if (time === item.time)
        return notify("Move the playhead to where the sound should be heard.");
      change(item.id, { time });
    },
    /** From where to play the clip to find out how a sound fits. */
    before(item: ClipSound) {
      const clip = current()?.clip;
      const extent = extentOf(item.sound, library.sounds);
      return clip ? momentBefore(clip, item, extent) : item.time;
    },
    /** Another sound at the same moment. */
    replace(id: string, sound: SoundChoice) {
      setLast(sound);
      if (change(id, { sound, seconds: undefined })) hear(sound);
    },
    remove(id: string) {
      const sounds = current()?.sounds ?? [];
      const item = sounds.find((item) => item.id === id);
      if (!item || !put(sounds.filter((other) => other !== item))) return;
      open(undefined);
      notify(`Took out “${soundName(item.sound)}”.`, "Bring it back");
    },
    copyToAll(item: ClipSound) {
      const here = current();
      if (!here) return;
      const { clips, count } = copySound(
        item,
        here.clip,
        here.project.clips,
        PROJECT_LIMITS.soundsPerClip,
        uid,
      );
      if (!count)
        return notify(
          "Every other clip has this sound, or is too short for it.",
        );
      if (update({ clips }))
        notify(
          count === 1
            ? "One more clip has this sound now."
            : `${count} more clips have this sound now.`,
          "Take it back",
        );
    },
    /** Makes those that come by themselves into some that can be changed. */
    takeOver() {
      const here = current();
      if (!here) return;
      const { project, clip, sounds } = here;
      const added = addedSounds(projectForClip(project, clip), clip);
      if (sounds.length + added.length > PROJECT_LIMITS.soundsPerClip)
        return notify(TOO_MANY);
      const next = {
        ...clip,
        sounds: sortSounds([...sounds, ...asOwnSounds(added, clip, uid)]),
        appearance: { ...clip.appearance, soundFor: [] },
      };
      if (
        update({
          clips: project.clips.map((other) => (other === clip ? next : other)),
        })
      )
        notify(
          "You can change each sound of this clip now. New ones do not come by themselves anymore.",
          "Take it back",
        );
    },
    /** A new file is heard at the playhead, or takes the place of a lost one. */
    async addFile(file: File, missing?: string) {
      const target = projectRef.current?.id;
      const added = await library.addSound(file, missing);
      const project = projectRef.current;
      // Somebody may have opened another project by now.
      if (!added || !project || project.id !== target) return;
      const { id, name } = added;
      if (!missing) return add({ id, name });
      const clips = withFile(project.clips, { id, name });
      if (clips !== project.clips) update({ clips });
    },
  };
}
