import {
  compare,
  keyOf,
  type Captions,
  type Comparison,
} from "./correct-captions";
import { findNames, type FoundName, type KnownNames } from "./names";
import type { Project } from "./types";

/** Looks for the names that somebody uses, wherever they were misheard. */
export const compareWithNames = (
  project: Pick<Project, "cues" | "words">,
  known: KnownNames,
): Comparison<FoundName> =>
  compare(project, (texts) => findNames(texts, known));

export type NamedCaptions = {
  captions: Captions;
  /** The names that were misheard, and how many times that was. */
  names: string[];
  corrected: number;
  /** How many other words may be one of the names. */
  open: number;
};
/** New captions with all the names that are in them for sure. */
export function withNames(
  captions: Captions,
  known: KnownNames,
): NamedCaptions {
  const { readings, differences, correct } = compareWithNames(captions, known);
  const sure = new Set(
    readings.filter(({ same, isWord }) => same && !isWord).map(keyOf),
  );
  const found = differences.filter(({ key }) => sure.has(key));
  const decided = new Map(differences.map(({ key }) => [key, sure.has(key)]));
  return {
    captions: found.length ? correct(decided) : captions,
    names: [...new Set(found.map(({ name }) => name))],
    corrected: found.reduce((sum, { count }) => sum + count, 0),
    open: differences.filter(
      ({ key, same, isKnown }) => !sure.has(key) && (same || !isKnown),
    ).length,
  };
}
