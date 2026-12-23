import { excerptOf, inSource, partOf } from "./excerpts";
import type { Parts } from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
import {
  describeSpeaker,
  formerNumbers,
  givenName,
  knownSpeakers,
  newSpeaker,
  speakersIn,
  withSpeakers,
  type Spoken,
} from "./speakers";
import type { Cue, SpeakerInfo, Word } from "./types";

/**
 * Captions for some videos of a source, next to those of the others. Whoever
 * listened to them has given people the numbers that they have already. A file
 * only has names for them, and may have none: then they are somebody new.
 */
export function addCaptions(
  before: Spoken & Parts,
  added: Spoken,
  /** The videos that they are for, by their numbers. */
  only: readonly number[],
): Spoken {
  const part = partOf(before);
  const split = <T extends Cue | Word>(said: readonly T[] = []) => {
    const own: T[] = [];
    const others: T[] = [];
    for (const item of said)
      (only.includes(part(item)) ? own : others).push(item);
    return { own, others };
  };
  const [cues, words] = [split(before.cues), split(before.words)];
  const { numbers, speakers } = added.speakers
    ? recognize(before, cues.own, added.cues, added.speakers)
    : { numbers: undefined, speakers: before.speakers };
  const { words: spoken = [], ...next } = withSpeakers(
    { cues: cues.own, words: words.own },
    added,
    speakers,
    numbers,
  );
  // Whatever begins at the same time stays in its order.
  const byStart = (a: Cue | Word, b: Cue | Word) => a.start - b.start;
  const allWords = [...words.others, ...spoken].sort(byStart);
  return {
    ...next,
    cues: [...cues.others, ...next.cues].sort(byStart),
    ...(allWords.length > 0 && { words: allWords }),
  };
}

/** Captions with the times of the video that they are for. */
export type PartCaptions = Pick<Spoken, "cues" | "speakers"> & { part: number };
/** Captions from several files, each of which is for another video. */
export const captionsTogether = (
  source: Parts,
  files: readonly PartCaptions[],
): Pick<Spoken, "cues"> & { speakers: SpeakerInfo[] } =>
  // People are numbered as they come, whatever order the files are in.
  [...files]
    .sort((a, b) => a.part - b.part)
    .reduce(
      (before, { cues, speakers = [], part }) => ({
        speakers: [],
        ...addCaptions(
          { ...before, parts: source.parts, duration: source.duration },
          { cues: inSource(excerptOf(source, [part]), cues), speakers },
          [part],
        ),
      }),
      { cues: [] as Cue[], speakers: [] as SpeakerInfo[] },
    );

/** Which numbers the people of a file have in a project. */
function recognize(
  before: Spoken,
  /** The captions that the file has other ones for. */
  former: readonly Cue[],
  cues: readonly Cue[],
  named: SpeakerInfo[],
) {
  const nameOf = (speakers: Spoken["speakers"], speaker: number) =>
    givenName({ speakers }, speaker).toLocaleLowerCase();
  const byName = new Map(
    knownSpeakers(before).map((speaker) => [
      nameOf(before.speakers, speaker),
      speaker,
    ]),
  );
  byName.delete("");
  const numbers = new Map<number, number>();
  const strangers: number[] = [];
  for (const speaker of speakersIn(cues)) {
    const number = byName.get(nameOf(named, speaker));
    if (number === undefined) strangers.push(speaker);
    else numbers.set(speaker, number);
  }
  let { speakers } = before;
  const byTime = formerNumbers(former, cues);
  for (const speaker of strangers) {
    const name = nameOf(named, speaker);
    const taken = [...numbers.values()];
    const same = byTime.get(speaker);
    // Whoever has another name is somebody else.
    const isSame =
      same !== undefined &&
      !taken.includes(same) &&
      !(name && nameOf(speakers, same));
    const number = isSame
      ? same
      : (newSpeaker(before, taken) ?? PROJECT_LIMITS.speakers - 1);
    numbers.set(speaker, number);
    speakers = describeSpeaker(speakers, number, named[speaker] ?? {});
  }
  return { numbers, speakers };
}
