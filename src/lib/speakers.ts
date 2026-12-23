import { assign } from "./assign";
import { PROJECT_LIMITS } from "./project-limits";
import type { Cue, Project, SpeakerInfo, Word } from "./types";

type Range = { start: number; end: number };
/** What is said, and by whom. */
export type Spoken = Pick<Project, "cues" | "words" | "speakers">;
type Speakers = Pick<Project, "speakers">;

const inOrder = (speakers: Iterable<number | undefined>): number[] =>
  [...new Set(speakers)]
    .filter((speaker) => speaker !== undefined)
    .sort((a, b) => a - b);
/** Everybody who says something, in the order of their numbers. */
export const speakersIn = (cues: readonly Cue[]): number[] =>
  inOrder(cues.map(({ speaker }) => speaker));
/** Those who have a name already, too, whether they say something or not. */
export const knownSpeakers = ({
  cues,
  speakers = [],
}: Pick<Spoken, "cues" | "speakers">): number[] =>
  inOrder([
    ...speakersIn(cues),
    ...speakers.map(({ name }, speaker) =>
      name?.trim() ? speaker : undefined,
    ),
  ]);

const inOneLine = (text: string) => text.replace(/\s+/g, " ").trim();
/** The name that somebody was given, if any. */
export const givenName = ({ speakers }: Speakers, speaker = -1): string =>
  inOneLine(speakers?.[speaker]?.name ?? "");
const WITHOUT_NAME = "Speaker";
export const speakerName = (project: Speakers, speaker: number): string =>
  givenName(project, speaker) || `${WITHOUT_NAME} ${speaker + 1}`;
/** Says who talks in a text. Somebody who is alone in it needs no name. */
export function speakerLabels(
  said: readonly Pick<Cue, "speaker">[],
  project: Speakers,
): (speaker: number | undefined) => string {
  const alone = new Set(said.map(({ speaker }) => speaker)).size < 2;
  return (speaker) =>
    alone || speaker === undefined ? "" : speakerName(project, speaker);
}
/** What a file calls somebody, unless that is no name at all. */
export const nameFrom = (label: string): string => {
  const name = inOneLine(label);
  return /^speaker[ _]?\d+$/i.test(name)
    ? ""
    : name.slice(0, PROJECT_LIMITS.speakerNameCharacters).trim();
};

/** Light colors with hues of their own, which can be read on any picture. */
const COLORS = [
  "#c4b5fd",
  "#fdba74",
  "#5eead4",
  "#f9a8d4",
  "#ffd166",
  "#93c5fd",
  "#d4f77d",
  "#fca5a5",
];
/** Where a color is in a space in which distances look the way they are. */
function place(color: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(color.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [
    0.2105 * l + 0.7936 * m - 0.0041 * s,
    1.978 * l - 2.4286 * m + 0.4506 * s,
    0.0259 * l + 0.7828 * m - 0.8087 * s,
  ];
}
const PLACES = COLORS.map((color) => ({ color, at: place(color) }));
/** What looks most different from all of these, as long as something is left. */
function mostUnlike(taken: readonly string[]): string | undefined {
  const others = taken.map(place);
  const [best] = PLACES.filter(({ color }) => !taken.includes(color))
    .map(({ color, at: [l, a, b] }) => ({
      color,
      apart: Math.min(
        ...others.map((other) =>
          Math.hypot(l - other[0], a - other[1], b - other[2]),
        ),
      ),
    }))
    .sort((one, other) => other.apart - one.apart);
  return best?.color;
}
/**
 * The color of what somebody says: the one that was chosen, or else the accent
 * for the first of them, and for the others what differs most from all that
 * are there already.
 */
export function speakerColor(
  { accent, speakers = [] }: Pick<Project, "accent" | "speakers">,
  speaker: number,
): string {
  const chosen = speakers.map(({ color }) => color?.toLowerCase());
  if (chosen[speaker]) return chosen[speaker];
  const main = accent.toLowerCase();
  const taken = [main, ...chosen.filter((color) => color !== undefined)];
  let color: string | undefined = main;
  for (let next = 0; next <= speaker; next++) {
    if (chosen[next]) continue;
    // Somebody else may have wanted the accent.
    color = next === 0 && !chosen.includes(main) ? main : mostUnlike(taken);
    if (!color) return COLORS[speaker % COLORS.length];
    taken.push(color);
  }
  return color;
}

/** The same people with something changed about one of them. */
export function describeSpeaker(
  speakers: readonly SpeakerInfo[] = [],
  speaker: number,
  changes: SpeakerInfo,
): SpeakerInfo[] | undefined {
  const next = Array.from(
    { length: Math.max(speakers.length, speaker + 1) },
    (_, index): SpeakerInfo => {
      const known = speakers[index] ?? {};
      if (index !== speaker) return known;
      const { name, color } = { ...known, ...changes };
      return { ...(name && { name }), ...(color && { color }) };
    },
  );
  while (next.length && !Object.keys(next[next.length - 1]).length) next.pop();
  return next.length ? next : undefined;
}

/** Two who have the same name, and so may be one person after all. */
export function sameNames(project: Speakers): [number, number] | undefined {
  const seen = new Map<string, number>();
  for (const speaker of (project.speakers ?? []).keys()) {
    const name = givenName(project, speaker).toLocaleLowerCase();
    const other = seen.get(name);
    if (name && other !== undefined) return [other, speaker];
    seen.set(name, speaker);
  }
}

/** A number that nobody has yet, unless there are too many people already. */
export function newSpeaker(
  { cues, words = [], speakers = [] }: Spoken,
  besides: Iterable<number> = [],
): number | undefined {
  const taken = new Set([
    ...[...cues, ...words].map(({ speaker }) => speaker),
    ...speakers.map((known, speaker) =>
      Object.keys(known).length ? speaker : undefined,
    ),
    ...besides,
  ]);
  for (let speaker = 0; speaker < PROJECT_LIMITS.speakers; speaker++)
    if (!taken.has(speaker)) return speaker;
}

export function saidBy<T extends Cue | Word>(
  said: T,
  speaker: number | undefined,
): T {
  if (said.speaker === speaker) return said;
  const next: T = { ...said, speaker };
  if (speaker === undefined) delete next.speaker;
  return next;
}

/** Captions that say the same as those before in other words, one by one. */
export const inOtherWords = (
  before: readonly Cue[],
  captions: readonly Cue[],
): Cue[] => captions.map((cue, index) => saidBy(cue, before[index]?.speaker));

/** Says who talks in some captions that follow each other. */
export function assignSpeaker(
  { cues, words }: Spoken,
  first: number,
  /** The caption after the last one. */
  end: number,
  speaker: number | undefined,
): Partial<Spoken> {
  const from = cues[first].start;
  const to = cues.slice(first, end).reduce((x, cue) => Math.max(x, cue.end), 0);
  return {
    cues: cues.map((cue, index) =>
      index >= first && index < end ? saidBy(cue, speaker) : cue,
    ),
    ...(words && {
      words: words.map((word) => {
        const middle = (word.start + word.end) / 2;
        return middle >= from && middle < to ? saidBy(word, speaker) : word;
      }),
    }),
  };
}

/** Two numbers turn out to be one person, who keeps the second number. */
export function joinSpeakers(
  { cues, words, speakers = [] }: Spoken,
  other: number,
  speaker: number,
): Partial<Spoken> {
  const settle = <T extends Cue | Word>(said: T) =>
    said.speaker === other ? saidBy(said, speaker) : said;
  const name =
    givenName({ speakers }, speaker) || givenName({ speakers }, other);
  const color = speakers[speaker]?.color ?? speakers[other]?.color;
  return {
    cues: cues.map(settle),
    ...(words && { words: words.map(settle) }),
    speakers: describeSpeaker(
      describeSpeaker(speakers, speaker, { name, color }),
      other,
      { name: undefined, color: undefined },
    ),
  };
}

/** Who talks at a moment that has no caption yet, if there can be no doubt. */
export function speakerAround(
  cues: readonly Cue[],
  time: number,
): number | undefined {
  const next = cues.findIndex(({ start }) => start > time);
  const before = cues.at(next < 0 ? -1 : Math.max(0, next - 1));
  const after = cues.at(next);
  return before?.speaker === after?.speaker ? before?.speaker : undefined;
}

/** For each caption, the first one after it in which somebody else talks. */
export function endsOfTurns(cues: readonly Cue[]): number[] {
  const ends = Array<number>(cues.length);
  for (let index = cues.length - 1; index >= 0; index--)
    ends[index] =
      index + 1 < cues.length && cues[index + 1].speaker === cues[index].speaker
        ? ends[index + 1]
        : index + 1;
  return ends;
}
/** When somebody talks for longest, so that their voice can be recognized. */
export function longestTurn(
  cues: readonly Cue[],
  speaker: number,
): Range | undefined {
  const ends = endsOfTurns(cues);
  let longest: Range | undefined;
  for (let first = 0; first < cues.length; first = ends[first]) {
    if (cues[first].speaker !== speaker) continue;
    const { start } = cues[first];
    const { end } = cues[ends[first] - 1];
    if (!longest || end - start > longest.end - longest.start)
      longest = { start, end };
  }
  return longest;
}

/** Tells how long everybody talks from one moment to another. */
function createTalk(said: readonly (Cue | Word)[]) {
  const turns = said
    .filter(({ speaker }) => speaker !== undefined)
    .sort((a, b) => a.start - b.start);
  // Nearly always, the next question is about a later moment.
  let [first, asked] = [0, 0];
  return ({ start, end }: Range): Map<number, number> => {
    if (start < asked) first = 0;
    asked = start;
    while (first < turns.length && turns[first].end <= start) first++;
    const talk = new Map<number, number>();
    for (let at = first; at < turns.length && turns[at].start < end; at++) {
      const { speaker = 0, ...turn } = turns[at];
      const seconds = Math.min(end, turn.end) - Math.max(start, turn.start);
      if (seconds > 0) talk.set(speaker, (talk.get(speaker) ?? 0) + seconds);
    }
    return talk;
  };
}
const whoTalksMost = (talk: Map<number, number>): number | undefined =>
  [...talk].sort((a, b) => b[1] - a[1])[0]?.[0];

/** Whoever talks most in other words of the same recording says these. */
export function asSaidIn<T extends Cue | Word>(
  known: readonly (Cue | Word)[],
  said: readonly T[],
): T[] {
  const talk = createTalk(known);
  return said.map((item) =>
    saidBy(item, whoTalksMost(talk(item)) ?? item.speaker),
  );
}

/** The numbers that people had before, for those of their new ones who had. */
export function formerNumbers(
  before: readonly Cue[],
  cues: readonly Cue[],
): Map<number, number> {
  const talkBefore = createTalk(before);
  const together = new Map(
    speakersIn(cues).map((speaker) => [speaker, new Map<number, number>()]),
  );
  for (const cue of cues) {
    const sums = together.get(cue.speaker ?? -1);
    for (const [speaker, seconds] of talkBefore(cue))
      sums?.set(speaker, (sums.get(speaker) ?? 0) + seconds);
  }
  const former = speakersIn(before);
  const rows = [...together.values()];
  const columns = assign(
    // Or somebody who has not been known yet.
    rows.map((sums) => [
      ...former.map((speaker) => -(sums.get(speaker) ?? 0)),
      ...rows.map(() => 0),
    ]),
  );
  const numbers = new Map<number, number>();
  const everybody = [...together.keys()];
  everybody.forEach((speaker, row) => {
    const same = former[columns[row]];
    if (same !== undefined && rows[row].has(same)) numbers.set(speaker, same);
  });
  return numbers;
}

/**
 * New captions for the same recording. Who talks when has not changed by that,
 * so what is known about it stays, unless they know better.
 */
export function replaceCaptions(before: Spoken, captions: Spoken): Spoken {
  let { speakers } = before;
  if (!speakersIn(captions.cues).length)
    return withSpeakers(before, captions, speakers);
  if (!speakers) return withSpeakers(before, captions, captions.speakers);
  const numbers = formerNumbers(before.cues, captions.cues);
  for (const speaker of speakersIn(captions.cues))
    if (!numbers.has(speaker)) {
      const nobody = newSpeaker({ cues: [], speakers }, numbers.values());
      numbers.set(speaker, nobody ?? PROJECT_LIMITS.speakers - 1);
    }
  captions.speakers?.forEach((info, speaker) => {
    const number = numbers.get(speaker);
    if (number !== undefined)
      speakers = describeSpeaker(speakers, number, info);
  });
  return withSpeakers(before, captions, speakers, numbers);
}
/**
 * New captions, and words for them. Whatever does not know who says it is said
 * by whoever was known to talk then.
 */
export function withSpeakers(
  before: Pick<Spoken, "cues" | "words">,
  captions: Pick<Spoken, "cues" | "words">,
  speakers: Spoken["speakers"],
  /** What people are called from now on, unless that stays as it is. */
  numbers?: ReadonlyMap<number, number>,
): Spoken {
  const settle = <T extends Cue | Word>(said: T) =>
    numbers ? saidBy(said, numbers.get(said.speaker ?? -1)) : said;
  const known = speakersIn(before.cues).length ? before.cues : before.words;
  const cues = speakersIn(captions.cues).length
    ? captions.cues.map(settle)
    : asSaidIn(known ?? [], captions.cues);
  const { words = before.words } = captions;
  const knowWho = captions.words?.some(({ speaker }) => speaker !== undefined);
  return {
    cues,
    ...(words && {
      words: knowWho ? words.map(settle) : asSaidIn(cues, words),
    }),
    ...(speakers && { speakers }),
  };
}
