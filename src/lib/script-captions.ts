import { spread } from "./caption-words";
import {
  compare,
  decide,
  finderOf,
  rewrite,
  rewriteWords,
  type Captions,
  type Comparison,
} from "./correct-captions";
import { isCorrection, readAlong, type Reading } from "./follow-script";
import { captionsOfParts } from "./part-captions";
import type { Parts } from "./parts";
import type { SpeechChunk } from "./transcript";
import type { Project, Word } from "./types";

/** What a script says about captions. */
export type ScriptComparison = Pick<Comparison, "differences" | "correct"> & {
  /** Words that only get other signs around them, or a capital letter. */
  signs: number;
  /** How much of what is said follows the script, from 0 to 1. */
  share: number;
};

/** Looks for what somebody read from a script, wherever that is. */
export function compareWithScript(
  project: Pick<Project, "cues" | "words">,
  script: string,
): ScriptComparison {
  const { differences, readings, texts, correct } = compare(
    project,
    (texts) => readAlong(texts, script),
    isCorrection,
  );
  const isSame = decide(readings);
  let [followed, signs] = [0, 0];
  for (const reading of readings) {
    const { from, to, opening, said, closing } = reading;
    if (isSame(reading)) followed += to - from;
    if (isCorrection(reading) && isSame(reading)) continue;
    const before = texts.slice(from, to).join(" ");
    if (opening + said + closing !== before) signs++;
  }
  return {
    differences,
    signs,
    share: texts.length ? followed / texts.length : 0,
    correct,
  };
}

/**
 * New captions for what a speech model has just heard. The script also tells
 * where sentences end, which is where captions end.
 */
export function captionsFromScript(
  heard: { chunks: readonly SpeechChunk[]; words?: readonly Word[] },
  script: string,
  { parts, duration }: Parts,
):
  | (Captions & { /** How many words were misheard. */ corrected: number })
  | null {
  const findIn = finderOf((texts) => readAlong(texts, script));
  const pieces = heard.chunks.map((chunk, at) => {
    const start = chunk.timestamp[0] ?? heard.chunks[at - 1]?.timestamp[1] ?? 0;
    const end =
      chunk.timestamp[1] ?? heard.chunks[at + 1]?.timestamp[0] ?? duration;
    return { ...chunk, start, end: Math.max(start, end) };
  });
  const { readings } = findIn(pieces);
  if (!readings.some(({ same }) => same)) return null;
  const corrects = decide(readings);
  const chunks = rewrite(
    pieces,
    ({ start, end }, texts) => spread(start, end, texts),
    readings,
    corrects,
  ).map(({ text, speaker, start, end }): SpeechChunk => ({
    text,
    ...(speaker !== undefined && { speaker }),
    timestamp: [start, end],
  }));
  return {
    cues: captionsOfParts(chunks, { parts, duration }),
    ...(heard.words && {
      words: rewriteWords(heard.words, findIn(heard.words).readings, corrects),
    }),
    corrected: readings.filter(
      (reading: Reading) => corrects(reading) && isCorrection(reading),
    ).length,
  };
}
