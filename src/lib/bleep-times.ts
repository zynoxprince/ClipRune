import {
  decisionOn,
  decisionsOf,
  leavesOut,
  momentOf,
  rulesFor,
  type Bleeping,
  type Located,
} from "./bleeps";
import { keptRanges, speedOf, type ClipRange } from "./cuts";
import { placesIn, type Rules } from "./swear-words";
import { clipWords, type SpokenWord } from "./text-cuts";
import type { Project } from "./types";
import { wordsDuring } from "./word-times";

type Range = { start: number; end: number };
export type Bleeped = Bleeping &
  Pick<Project, "cues" | "words" | "waveform" | "parts">;

/** Something that is said in a source and that nobody gets to hear. */
export type Hidden = Range & {
  /** What it is, as far as anybody knows. */
  text: string;
  /** When its words are said, which it is about. */
  of: [start: number, end: number];
  /** How much more is left out before and after them. */
  around: number;
  estimated: boolean;
  /** Of a decision that somebody has made. All others come from a list. */
  id?: string;
};

/** No word begins and ends exactly where a speech model says. */
const AROUND = 0.05;
/**
 * In 160 sentences with known times this covered 98% of all longer words where
 * captions began and ended with their words, and 94% where sentences had been
 * split up.
 */
const AROUND_ESTIMATE = 0.2;
/** A word can begin before a clip does. */
const NEAR = 2;

/** All that is left out in some time of a source, in the order of the source. */
export function hiddenIn(project: Bleeped, range: Range): Hidden[] {
  if (!leavesOut(project)) return [];
  const { words = [], cues } = project;
  const bleeps = decisionsOf(project);
  const near = { start: range.start - NEAR, end: range.end + NEAR };
  const said = clipWords(project, near);
  const [timed, others] = [false, true].map((estimated) =>
    said.filter((word) => !!word.estimated === estimated),
  );
  const found = foundIn(timed, rulesFor(project, words));
  // Captions may have been corrected to something harmless, but not the sound.
  for (const item of foundIn(
    wordsDuring(words, near),
    rulesFor(project, words),
  ))
    if (!found.some((other) => overlap(other, item))) found.push(item);
  found.push(...foundIn(others, rulesFor(project, cues)));
  const hidden = found.filter((item) => !decisionOn(bleeps, item)).map(widened);
  for (const bleep of bleeps) {
    if (bleep.off || !overlap(bleep, near)) continue;
    const { id, of } = bleep;
    const about = said.filter((word) => decisionOn([bleep], word));
    const text = about.map(({ text }) => text).join(" ");
    const estimated = about.some(({ estimated }) => estimated);
    // Whoever has moved its edges knows better than anybody else. Otherwise,
    // another transcript can have its words begin earlier, or end later.
    const { start, end } = of ? bleep : reachOf([bleep, ...about]);
    const item = { id, start, end, of: of ?? [start, end], around: 0 };
    const all: Hidden = { ...item, text, estimated };
    hidden.push(of ? all : widened(all));
  }
  return hidden
    .filter((item) => overlap(item, range))
    .sort((a, b) => a.start - b.start);
}
const overlap = (a: Range, b: Range) => a.start < b.end && a.end > b.start;
/** From where to where some words are said. */
export const reachOf = (words: readonly Range[]): Range => ({
  start: Math.min(...words.map(({ start }) => start)),
  end: Math.max(...words.map(({ end }) => end)),
});
const widened = (item: Hidden): Hidden => {
  const around = item.estimated ? AROUND_ESTIMATE : AROUND;
  const { start, end } = item;
  return { ...item, start: start - around, end: end + around, around };
};
/** What the lists have of some words that follow each other. */
function foundIn(
  words: readonly SpokenWord[],
  rules: Rules | undefined,
): Hidden[] {
  if (!rules || !words.length) return [];
  let text = "";
  const located = words.map((word): Located => {
    const from = text.length;
    text += `${word.text} `;
    return { ...word, from, to: text.length - 1 };
  });
  return placesIn(text, rules).map((place) => {
    const { start, end } = momentOf(place, located);
    return {
      ...{ start, end, of: [start, end], around: 0 },
      text: text.slice(place.from, place.to),
      estimated: !!words[0].estimated,
    };
  });
}

/** Whether a word is one of those that nobody gets to hear. */
export function isHidden(
  { start, end, estimated }: SpokenWord,
  hidden: readonly Hidden[],
): boolean {
  const middle = (start + end) / 2;
  return hidden.some(
    ({ start, end, of, around }) =>
      (middle >= of[0] && middle <= of[1]) ||
      // More words may be under it since somebody has moved its edges.
      (!estimated && middle > start + around && middle < end - around),
  );
}

/** Less of a word than this cannot be recognized. */
const LEAST = 0.02;
/** What is left out of a clip, without what its cuts take out anyway. */
export const hiddenInClip = (project: Bleeped, clip: ClipRange): Hidden[] => {
  const kept = keptRanges(clip);
  return hiddenIn(project, clip).filter((item) =>
    kept.some((range) => isHeard(item, range)),
  );
};
const isHeard = (
  { start, end, around }: Hidden,
  [from, to]: readonly [number, number],
) => Math.min(to, end - around) - Math.max(from, start + around) >= LEAST;

/**
 * Whether it would help to know where nobody speaks: words whose times are only
 * estimated are never said in a pause.
 */
export const wantsPauses = (project: Bleeped, clip: ClipRange): boolean =>
  !project.waveform?.quiet &&
  hiddenInClip(project, clip).some(({ estimated }) => estimated);

/** Shorter breaks between two of them would only stutter. */
const TOGETHER = 0.12;
/** Another tempo moves words a little away from their moment. */
const STRETCHED = 0.045;
/** When nobody gets to hear what is said, in seconds of the finished clip. */
export function hiddenTimes(
  project: Bleeped,
  clip: ClipRange,
): [start: number, end: number][] {
  const speed = speedOf(clip);
  const more = speed === 1 ? 0 : STRETCHED;
  const hidden = hiddenIn(project, clip);
  const times: [number, number][] = [];
  let before = 0;
  for (const range of keptRanges(clip)) {
    const [from, to] = range;
    for (const item of hidden) {
      if (!isHeard(item, range)) continue;
      const start = Math.max(from, item.start) - from + before;
      const end = Math.min(to, item.end) - from + before;
      times.push([Math.max(0, start / speed - more), end / speed + more]);
    }
    before += to - from;
  }
  return times
    .map(([start, end]): [number, number] => [
      start,
      Math.min(end, before / speed),
    ])
    .sort((a, b) => a[0] - b[0])
    .reduce<[number, number][]>((all, [start, end]) => {
      const last = all.at(-1);
      if (last && start - last[1] < TOGETHER) last[1] = Math.max(last[1], end);
      else all.push([start, end]);
      return all;
    }, []);
}
