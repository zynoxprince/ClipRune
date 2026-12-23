import { addedSounds, asOwnSounds, soundsIn, sortSounds } from "./clip-sounds";
import {
  momentsOf,
  outputClock,
  outputDuration,
  sourceClock,
  type ClipRange,
} from "./cuts";
import { extentOf, soundKey, type Extent } from "./effect-sounds";
import type { Clip, ClipSound, MusicChoice, Project } from "./types";

type Range = { start: number; end: number };

/** Closer to the end of a clip, nobody would hear anything of a sound. */
const ENDING = 0.05;
/** The playhead rests where a clip is over, but no sound begins there. */
const LAST_MOMENT = 0.5;
/** A sound that is cut any shorter is only a click. */
export const SHORTEST_SOUND = 0.1;
/** Those that can go on do that for a minute at most. */
const LONGEST_SOUND = 60;

/** Where a sound can be heard in a clip, as near to some moment as possible. */
export function momentNear(clip: ClipRange, time: number): number {
  const moments = momentsOf(clip);
  const last = moments.at(-1);
  if (!last) return clip.start;
  const next = moments.find(
    ({ end }) => time < end - (end === last.end ? ENDING : 0),
  );
  return next
    ? Math.max(next.start, time)
    : Math.max(last.start, last.end - LAST_MOMENT);
}

/** Tells from when to when a sound is heard, by the times of the source. */
export function soundSpans(clip: ClipRange) {
  const clock = outputClock(clip);
  const at = sourceClock(clip);
  const moments = momentsOf(clip);
  return (
    { time, seconds }: Pick<ClipSound, "time" | "seconds">,
    { seconds: all, lead }: Extent,
  ): Range => {
    const from = clock(time) - lead;
    // What a clip leaves out before or after it is not a part of the sound.
    const moment = moments.find(({ end }) => time < end) ?? clip;
    return {
      start: Math.max(moment.start, at(Math.max(0, from))),
      end: Math.min(moment.end, at(Math.max(0, from + (seconds ?? all)))),
    };
  };
}

/** A sound as the timeline shows it. */
export type SoundBlock = Range & {
  id: string;
  item: ClipSound;
  /** Nobody has put it there. */
  byItself?: boolean;
};
export function soundBlocks(
  clip: Clip,
  /** Those that somebody has added on this device. */
  files: Parameters<typeof extentOf>[1],
  /** With the clip's own settings, for those that come by themselves. */
  project?: Project,
): SoundBlock[] {
  const spans = soundSpans(clip);
  const block = (item: ClipSound): SoundBlock => ({
    ...{ id: item.id, item },
    ...spans(item, extentOf(item.sound, files)),
  });
  const added = project ? addedSounds(project, clip) : [];
  const nameOf = (index: number) =>
    `${added[index].happening} ${added[index].time}`;
  return [
    ...soundsIn(clip).map(block),
    ...asOwnSounds(added, clip, nameOf).map((item) => ({
      ...block(item),
      byItself: true,
    })),
  ];
}

/** Seconds that somebody wants to hear of a clip before a sound comes. */
const RUN_UP = 1;
/** From where to play a clip to find out how a sound fits. */
export function momentBefore(
  clip: ClipRange,
  { time }: Pick<ClipSound, "time">,
  { lead }: Extent,
): number {
  const from = outputClock(clip)(time) - lead - RUN_UP;
  return sourceClock(clip)(Math.max(0, from));
}

/** A sound that is dragged on the timeline, or by the end that it has there. */
export function dragSound(
  item: ClipSound,
  part: "whole" | "end",
  to: number,
  clip: ClipRange,
  extent: Extent,
): ClipSound {
  if (part === "whole") {
    const last = momentsOf(clip).at(-1)?.end ?? clip.end;
    return { ...item, time: momentNear(clip, Math.min(to, last - 2 * ENDING)) };
  }
  const clock = outputClock(clip);
  return withLength(item, clock(to) - clock(item.time) + extent.lead, extent);
}
/** One that is heard for so many seconds, or as long as it is by itself. */
export function withLength(
  item: ClipSound,
  seconds: number,
  extent: Extent,
): ClipSound {
  const rounded = Math.round(seconds * 100) / 100;
  const length = Math.min(longestSound(extent), rounded);
  const isAll = Math.abs(length - extent.seconds) < 0.01;
  return {
    ...item,
    seconds: isAll ? undefined : Math.max(SHORTEST_SOUND, length),
  };
}
/** How long a sound can be heard. */
export const longestSound = ({ seconds, every }: Extent) =>
  every ? LONGEST_SOUND : seconds;

/** The sounds that belong to a part of a clip. */
export const soundsBetween = (
  sounds: readonly ClipSound[],
  { start, end }: Range,
) => sortSounds(sounds.filter(({ time }) => time >= start && time < end));

/**
 * The clips after somebody has chosen a missing file again. It can be another
 * one, and then it has another name.
 */
export function withFile(clips: Clip[], file: MusicChoice): Clip[] {
  const isMeant = ({ sound }: ClipSound) =>
    typeof sound !== "string" &&
    sound.id === file.id &&
    sound.name !== file.name;
  if (!clips.some(({ sounds }) => sounds?.some(isMeant))) return clips;
  return clips.map((clip) => ({
    ...clip,
    ...(clip.sounds && {
      sounds: clip.sounds.map((item) =>
        isMeant(item) ? { ...item, sound: file } : item,
      ),
    }),
  }));
}

/**
 * The same sound for every clip, as far from its beginning as in this one, or
 * from its end where that is nearer. Clips that have it there already stay as
 * they are. Also tells how many clips got it.
 */
export function copySound(
  item: ClipSound,
  from: Clip,
  clips: readonly Clip[],
  most: number,
  newId: () => string,
): { clips: Clip[]; count: number } {
  const first = outputClock(from)(item.time);
  const left = outputDuration(from) - first;
  let count = 0;
  const next = clips.map((clip) => {
    if (clip.id === from.id) return clip;
    const { sounds = [] } = clip;
    const played = left < first ? outputDuration(clip) - left : first;
    const clock = outputClock(clip);
    if (
      sounds.length >= most ||
      played < 0 ||
      played >= outputDuration(clip) - ENDING ||
      soundsIn(clip).some(
        ({ sound, time }) =>
          soundKey(sound) === soundKey(item.sound) &&
          Math.abs(clock(time) - played) < 0.1,
      )
    )
      return clip;
    count++;
    const time = sourceClock(clip)(played);
    const copy = { ...item, id: newId(), time };
    return { ...clip, sounds: sortSounds([...sounds, copy]) };
  });
  return { clips: next, count };
}
