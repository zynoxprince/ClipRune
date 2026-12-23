import {
  hiddenIn,
  isHidden,
  reachOf,
  type Bleeped,
  type Hidden,
} from "./bleep-times";
import { decisionOn, decisionsOf } from "./bleeps";
import type { ClipRange } from "./cuts";
import { PROJECT_LIMITS } from "./project-limits";
import { clipWords, type SpokenWord } from "./text-cuts";
import type { Bleep } from "./types";

type Range = { start: number; end: number };
/** Gives an id to everything that is new. */
type NewId = () => string;

const isSame = (a: Range, b: Range) => a.start === b.start && a.end === b.end;
/** The words are only needed where they have to be looked for again. */
function named(words: readonly SpokenWord[]): Pick<Bleep, "text"> {
  const text = words.map(({ text }) => text).join(" ");
  return words.some(({ estimated }) => estimated) &&
    text.length <= PROJECT_LIMITS.bleepTextCharacters
    ? { text }
    : {};
}
/** The words of a source that a decision is about, or something hidden. */
const wordsAbout = (
  project: Bleeped,
  { start, end, of = [start, end] }: Range & Pick<Bleep, "of">,
  isAbout: (word: SpokenWord) => boolean,
): SpokenWord[] =>
  clipWords(project, {
    start: Math.min(start, of[0]),
    // The middle of the last word lies before the end of all of them.
    end: Math.max(end, of[1]) + 0.001,
  }).filter(isAbout);

/** All decisions once nobody gets to hear some words that follow each other. */
export function hideWords(
  project: Bleeped,
  words: readonly SpokenWord[],
  newId: NewId,
): Bleep[] {
  const { bleeps = [] } = project;
  const decisions = decisionsOf(project);
  // Those that a list has are left out again as soon as nobody objects.
  const kept = bleeps.filter(
    ({ off }, index) =>
      !off || !words.some((word) => decisionOn([decisions[index]], word)),
  );
  const hidden = hiddenIn({ ...project, bleeps: kept }, reachOf(words));
  const runs: SpokenWord[][] = [];
  let isOpen = false;
  for (const word of words) {
    const isNew = !isHidden(word, hidden);
    if (isNew && isOpen) runs.at(-1)!.push(word);
    else if (isNew) runs.push([word]);
    isOpen = isNew;
  }
  return [
    ...kept,
    ...runs.map((run) => ({ id: newId(), ...reachOf(run), ...named(run) })),
  ];
}

/** All decisions once everybody gets to hear some words again. */
export function showWords(
  project: Bleeped,
  words: readonly SpokenWord[],
  newId: NewId,
): Bleep[] {
  const { bleeps = [] } = project;
  const decisions = decisionsOf(project);
  const next = bleeps.flatMap((bleep, index): Bleep[] => {
    if (bleep.off) return [bleep];
    const now = decisions[index];
    const about = wordsAbout(project, now, (word) => !!decisionOn([now], word));
    const isShown = about.map((word) =>
      words.some((other) => isSame(word, other)),
    );
    if (!isShown.includes(true)) return [bleep];
    // What was left out together with them stays so, on both sides.
    const before = about.slice(0, isShown.indexOf(true));
    const after = about.slice(isShown.lastIndexOf(true) + 1);
    return [before, after]
      .filter((words) => words.length)
      .map((words, index) => {
        const id = index ? newId() : bleep.id;
        const range = reachOf(words);
        const rest: Bleep = { id, ...range, ...named(words) };
        if (!bleep.of) return rest;
        // Where somebody has moved an edge, that one stays where it is.
        const start = words === before ? bleep.start : range.start;
        const end = words === after ? bleep.end : range.end;
        return start < end
          ? { ...rest, start, end, of: [range.start, range.end] }
          : rest;
      });
  });
  const listed = hiddenIn({ ...project, bleeps: next }, reachOf(words)).filter(
    (item) => !item.id && words.some((word) => isHidden(word, [item])),
  );
  return [
    ...next,
    ...listed.map((item): Bleep => {
      const [start, end] = item.of;
      const words = named(wordsUnder(project, item));
      return { id: newId(), start, end, ...words, off: true };
    }),
  ];
}
const wordsUnder = (project: Bleeped, item: Hidden) =>
  wordsAbout(project, item, (word) => isHidden(word, [item]));

/** All decisions once one of what is left out is heard again. */
export function showHidden(
  project: Bleeped,
  item: Hidden,
  newId: NewId,
): Bleep[] {
  const words = wordsUnder(project, item);
  return words.length
    ? showWords(project, words, newId)
    : (project.bleeps ?? []).filter(({ id }) => id !== item.id);
}

/** All decisions once something is left out at another time, or for longer. */
export function moveHidden(
  project: Bleeped,
  item: Hidden,
  { start, end }: Range,
  newId: NewId,
): Bleep[] {
  const { bleeps = [] } = project;
  const { id = newId(), of } = item;
  const words = named(wordsUnder(project, item));
  // Around the very first word there is less to leave out.
  const moved: Bleep = { id, start: Math.max(0, start), end, of, ...words };
  return item.id
    ? bleeps.map((bleep) => (bleep.id === id ? moved : bleep))
    : [...bleeps, moved];
}

/** Nobody would notice that less is left out. */
export const SHORTEST_BLEEP = 0.05;
/** When something is left out after it was dragged, or one of its edges. */
export function dragHidden(
  { start, end }: Range,
  part: "start" | "end" | "whole",
  to: number,
  clip: Range,
): Range {
  const between = (lowest: number, value: number, highest: number) =>
    Math.max(lowest, Math.min(value, highest));
  if (part === "start")
    return { start: between(clip.start, to, end - SHORTEST_BLEEP), end };
  if (part === "end")
    return { start, end: between(start + SHORTEST_BLEEP, to, clip.end) };
  const from = between(clip.start, to, clip.end - (end - start));
  return { start: from, end: from + end - start };
}

/** Nobody hits a key right in the middle of a word. */
const REACH = 0.6;
/** The word of a clip that is said at some time, or the nearest one. */
export function wordAt(
  project: Bleeped,
  clip: ClipRange,
  time: number,
): SpokenWord | undefined {
  const away = ({ start, end }: Range) => Math.max(start - time, time - end, 0);
  const [nearest] = clipWords(project, clip).sort((a, b) => away(a) - away(b));
  return nearest && away(nearest) <= REACH ? nearest : undefined;
}
/** So long is a word that nobody has written down. */
const USUAL_WORD = 0.4;
/** Leaves out a moment of which nobody knows what is said. */
export function hideMoment(
  { bleeps = [] }: Bleeped,
  clip: Range,
  time: number,
  newId: NewId,
): Bleep[] {
  const start = Math.max(clip.start, Math.min(time, clip.end - USUAL_WORD));
  const end = Math.min(clip.end, start + USUAL_WORD);
  return [...bleeps, { id: newId(), start, end, of: [start, end] }];
}
