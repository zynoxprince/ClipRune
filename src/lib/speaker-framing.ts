import { greatest, type Look, type Person } from "./face-tracks";
import type { Project } from "./types";

/** A stretch of one voice, in source seconds. */
export type Voice = { speaker: number; start: number; end: number };
export type Speech = {
  /** When somebody starts to speak, after a pause or another voice. */
  starts: readonly number[];
  /** Who speaks when, if the transcript tells voices apart. */
  voices?: readonly Voice[];
};

/** Somebody who paused this long begins again, in seconds. */
const BREATH = 0.3;
/** The same voice after a longer silence counts as another turn. */
const SILENCE = 1;
const SENTENCE_END = /[.!?…]["'”’»)]*$/;

/** What is known about when people start to talk, and whose voice it is. */
export function speechIn(
  { words, cues, waveform }: Pick<Project, "words" | "cues" | "waveform">,
  { start, end }: { start: number; end: number },
): Speech {
  const spoken = (words?.length ? words : cues).filter(
    (part) => part.end > start && part.start < end,
  );
  if (!spoken.length)
    return {
      starts: (waveform?.quiet ?? [])
        .map(([, to]) => to)
        .filter((to) => to > start && to < end),
    };
  const starts: number[] = [];
  const voices: Voice[] = [];
  spoken.forEach((part, index) => {
    const before = spoken[index - 1];
    if (
      !before ||
      part.start - before.end >= BREATH ||
      part.speaker !== before.speaker ||
      SENTENCE_END.test(before.text.trim())
    )
      starts.push(part.start);
    const { speaker } = part;
    if (speaker === undefined) return;
    const last = voices.at(-1);
    if (last?.speaker === speaker && part.start - last.end < SILENCE)
      last.end = Math.max(last.end, part.end);
    else voices.push({ speaker, start: part.start, end: part.end });
  });
  const several = new Set(voices.map(({ speaker }) => speaker)).size > 1;
  return { starts, ...(several && { voices }) };
}

/** Mouths of listeners are measured to move this much, too. */
const STILL = 0.006;
/** Seconds before and after a look that say how much a mouth moves. */
const AROUND = 0.6;
/** What it costs to show somebody else, compared to what is seen each second. */
const SWITCH = 7;
/** People change over at the start of a sentence rather than within one. */
const AT_A_START = 0.5;
const NEAR_A_START = 0.45;
/** How much a mouth that moves more than others counts, each second. */
const CLEAR = 5;
/** Somebody who cannot be seen is not worth looking at, each second. */
const ABSENT = 5;
/** How much a voice that belongs to a face counts, each second. */
const KNOWN_VOICE = 6;
/** A voice belongs to a face if that mouth moves clearly more with it. */
const CLEARLY = 0.25;

/**
 * Whom to show at each look: whoever talks. Mouths tell it, and calmly: a
 * short "yes" from somebody else is no reason to turn the camera.
 */
export function whoTalks(
  people: readonly Person[],
  looks: readonly Look[],
  speech: Speech,
  /** More than 1 changes less often. */
  calm = 1,
): number[] {
  if (people.length < 2 || !looks.length) return looks.map(() => 0);
  const shares = mouthShares(people, looks);
  const voice = facesOfVoices(shares, looks, speech.voices ?? []);
  const gain = (who: number, index: number) =>
    lasts(looks, index) *
    (CLEAR * Math.log(shares[index][who] * people.length) -
      (people[who].seen.has(index) ? 0 : ABSENT) +
      (voice[index] === who ? KNOWN_VOICE : 0));
  const starting = duringAny(
    looks,
    speech.starts.map((start) => ({
      start: start - NEAR_A_START,
      end: start + NEAR_A_START,
    })),
  );
  const cost = (index: number) =>
    calm * SWITCH * (starting[index] ? AT_A_START : 1);
  return cheapestPath(people.length, looks, gain, cost);
}

/** Which of these ranges each look falls into. Both have to be in order. */
function duringAny<T extends { start: number; end: number }>(
  looks: readonly Look[],
  ranges: readonly T[],
): (T | undefined)[] {
  let next = 0;
  return looks.map(({ time }) => {
    while (next < ranges.length && ranges[next].end < time) next++;
    const range = ranges[next];
    return range && range.start <= time ? range : undefined;
  });
}

/** For how long a look counts. */
function lasts(looks: readonly Look[], index: number) {
  const next = looks[index + 1] ?? looks[index];
  const before = looks[index - 1] ?? looks[index];
  return Math.min(0.5, (next.time - before.time) / 2);
}

/** How much of all the mouth movement around each look is whose. */
function mouthShares(people: readonly Person[], looks: readonly Look[]) {
  const moves = people.map(({ seen }) => {
    let last: { mouth: number; time: number } | undefined;
    return looks.map(({ time }, index) => {
      const mouth = seen.get(index)?.mouth;
      if (typeof mouth !== "number") return;
      const before = last;
      last = { mouth, time };
      // Mouths open and close several times a second. A longer gap says no more.
      return before && time - before.time < 0.5
        ? Math.abs(mouth - before.mouth)
        : undefined;
    });
  });
  return looks.map(({ time }, index) => {
    const amounts = moves.map((moved) => {
      let sum = 0;
      let count = 0;
      for (const step of [-1, 1])
        for (
          let at = step < 0 ? index : index + 1;
          at >= 0 &&
          at < looks.length &&
          Math.abs(looks[at].time - time) <= AROUND;
          at += step
        ) {
          const amount = moved[at];
          if (amount === undefined) continue;
          sum += amount;
          count++;
        }
      return count ? sum / count : undefined;
    });
    const known = amounts.filter((amount) => amount !== undefined);
    const typical = known.length
      ? known.reduce((a, b) => a + b, 0) / known.length
      : 0;
    const counted = amounts.map((amount) => (amount ?? typical) + STILL);
    const all = counted.reduce((a, b) => a + b, 0);
    return counted.map((amount) => amount / all);
  });
}

/** Finds out which face each voice comes from, and says who that is when. */
function facesOfVoices(
  shares: readonly (readonly number[])[],
  looks: readonly Look[],
  voices: readonly Voice[],
): (number | undefined)[] {
  const heard = duringAny(looks, voices).map((voice) => voice?.speaker);
  const people = shares[0].length;
  const pairs = [...new Set(heard)].flatMap((speaker) => {
    if (speaker === undefined) return [];
    const during = shares.filter((_, index) => heard[index] === speaker);
    return Array.from({ length: people }, (_, who) => ({
      speaker,
      who,
      // 1 if the mouth moves as much as all others do on average.
      share:
        (during.reduce((sum, share) => sum + share[who], 0) / during.length) *
        people,
    }));
  });
  const faces = new Map<number, number>();
  for (const { speaker, who, share } of pairs.sort(
    (a, b) => b.share - a.share,
  )) {
    if (share < 1 + CLEARLY) break;
    if (!faces.has(speaker) && ![...faces.values()].includes(who))
      faces.set(speaker, who);
  }
  return heard.map((speaker) =>
    speaker === undefined ? undefined : faces.get(speaker),
  );
}

/** The best way through all looks, given what every change costs. */
function cheapestPath(
  people: number,
  looks: readonly Look[],
  gain: (who: number, index: number) => number,
  cost: (index: number) => number,
): number[] {
  const everybody = Array.from({ length: people }, (_, who) => who);
  let totals = everybody.map((who) => gain(who, 0));
  const cameFrom: number[][] = [];
  for (let index = 1; index < looks.length; index++) {
    const best = totals.indexOf(greatest(totals));
    const change = totals[best] - cost(index);
    const from = everybody.map((who) => (totals[who] >= change ? who : best));
    cameFrom.push(from);
    totals = everybody.map(
      (who) => Math.max(totals[who], change) + gain(who, index),
    );
  }
  let who = totals.indexOf(greatest(totals));
  const path = [who];
  for (const from of cameFrom.reverse()) path.push((who = from[who]));
  return path.reverse();
}
