import { excerptFrom, type Excerpt } from "./excerpts";
import { saidIn } from "./said";
import { knownSpeakers } from "./speakers";
import type { SpeechChunk } from "./transcript";
import type { Project } from "./types";
import type { Range } from "./voices";

/** A gap this short between two words of one person still sounds like them. */
const BREATH = 0.3;
/**
 * When everybody talks alone whom a window tells apart, in seconds from its
 * start and in the order in which people were first heard.
 */
export function turnsIn(
  chunks: readonly SpeechChunk[],
  /** Seconds at which the window starts. */
  offset: number,
): Map<number, Range[]> {
  const words = chunks
    .flatMap(({ speaker, timestamp: [start, end] }) =>
      speaker === undefined || start === null || end === null || end <= start
        ? []
        : [{ speaker, start: start - offset, end: end - offset }],
    )
    .sort((a, b) => a.start - b.start);
  const turns = new Map<number, Range[]>(
    chunks.flatMap(({ speaker }) =>
      speaker === undefined ? [] : [[speaker, []]],
    ),
  );
  /** Until when each of them has talked so far. */
  const until = new Map<number, number>();
  words.forEach(({ speaker, start, end }, index) => {
    let alone = true;
    for (const [other, stop] of until)
      if (other !== speaker && stop > start) alone = false;
    for (let next = index + 1; words[next]?.start < end; next++)
      if (words[next].speaker !== speaker) alone = false;
    const own = turns.get(speaker)!;
    const last = own.at(-1);
    if (
      alone &&
      last &&
      last.end === until.get(speaker) &&
      start - last.end < BREATH
    )
      last.end = Math.max(last.end, end);
    else if (alone) own.push({ start, end });
    until.set(speaker, Math.max(until.get(speaker) ?? 0, end));
  });
  return turns;
}

/** Where to listen to people who are in a project already. */
export type KnownVoices = {
  excerpt: Pick<Excerpt, "duration" | "stretches">;
  /** When everybody talks in this excerpt, by the number of the speaker. */
  turns: ReadonlyMap<number, readonly Range[]>;
};

/** So much of what one person says tells what they sound like, in seconds. */
const ENOUGH = 30;
/** What is said within this time is in memory at once. */
const MOST = 600;
/** Somebody can sound different in every sentence, so no turn is all of it. */
const LONGEST = 10;
/** A single word is mostly the sounds that it has. */
const SHORTEST = 0.5;

/** Where the voices can be heard that a project tells apart already. */
export function knownVoices(
  project: Pick<Project, "cues" | "words" | "speakers" | "parts">,
): KnownVoices | undefined {
  const speakers = knownSpeakers(project);
  if (!speakers.length) return;
  const said = saidIn(project, { start: 0, end: Infinity })
    .flatMap(({ said }) => said)
    .map(({ start, end, text, speaker }) => ({
      ...{ text, speaker },
      timestamp: [start, end] as [number, number],
    }));
  const turns = turnsIn(said, 0);
  const chosen = speakers
    .flatMap((speaker) => {
      let left = Math.min(ENOUGH, MOST / speakers.length);
      return [...(turns.get(speaker) ?? [])]
        .sort((a, b) => b.end - b.start - (a.end - a.start))
        .flatMap(({ start, end }) => {
          const seconds = Math.min(end - start, LONGEST, left);
          if (seconds < SHORTEST) return [];
          left -= seconds;
          return [{ speaker, start, end: start + seconds }];
        });
    })
    .sort((a, b) => a.start - b.start);
  const excerpt = excerptFrom(chosen.map(({ start, end }) => ({ start, end })));
  const heard = new Map(speakers.map((speaker) => [speaker, [] as Range[]]));
  chosen.forEach(({ speaker }, index) => {
    const { start, end } = excerpt.stretches[index];
    heard.get(speaker)!.push({ start, end });
  });
  return { excerpt, turns: heard };
}
