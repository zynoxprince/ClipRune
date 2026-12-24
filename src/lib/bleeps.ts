import { translationOf } from "./caption-languages";
import { wordsOf } from "./sentences";
import { languagesIn, type Said } from "./spoken-language";
import {
  inOrder,
  placesIn,
  starred,
  type Place,
  type Rules,
} from "./swear-words";
import type { Bleep, Cue, Project, SoundSettings, Word } from "./types";
import { clipWords } from "./text-cuts";
import { hasUnspacedWords, lettersOf } from "./word-likeness";
import { spreadSpeech, wordsDuring, wordTimes } from "./word-times";

/** What says which words nobody gets to hear, if anything does. */
export type Bleeping = Pick<
  SoundSettings,
  "bleep" | "bleepList" | "bleepShown"
> &
  Pick<Project, "bleeps">;
type Moment = { start: number; end: number };

/** Whether any word is left out at all, which is rare. */
export const leavesOut = ({ bleep, bleepList, bleeps }: Bleeping): boolean =>
  (!!bleep && bleep !== "keep") || !!bleepList?.length || !!bleeps?.length;

/** Words and names that somebody has typed, with commas between them. */
export function readWords(text: string): string[] {
  const words = new Map<string, string>();
  for (const part of text.split(/[,;，、؛،\n]+/u)) {
    const word = part.trim().replace(/\s+/gu, " ");
    // One star would stand for everything that anybody says.
    if (/[\p{L}\p{N}]/u.test(word) && !words.has(word.toLowerCase()))
      words.set(word.toLowerCase(), word);
  }
  return [...words.values()];
}

/** What to look for in what is said, or in what is written about it. */
export function rulesFor(
  { bleep, bleepList: own = [] }: Bleeping,
  said: Said,
): Rules | undefined {
  const swearing = bleep === "keep" ? undefined : bleep;
  if (!swearing && !own.length) return;
  return { swearing, own, languages: swearing ? languagesIn(said) : [] };
}

/** What somebody has decided about a word that is said at some time. */
export function decisionOn(
  bleeps: readonly Bleep[] = [],
  { start, end, estimated }: Moment & { estimated?: boolean },
): Bleep | undefined {
  const middle = (start + end) / 2;
  return bleeps.find(
    ({ start, end, of }) =>
      (of && middle >= of[0] && middle <= of[1]) ||
      // An estimate says nothing about what is really heard at that time.
      ((!of || !estimated) && middle >= start && middle <= end),
  );
}

/** So many seconds an estimate can be away from what is really said then. */
const AWAY = 2;
const spelled = (text: string) => lettersOf(text) || text;
/** Where the words of a decision are, by all that is known by now. */
function whereSaid(
  project: Parameters<typeof clipWords>[0],
  text: string,
  { start, end }: Moment,
): Moment | undefined {
  const letters = wordsOf(text).map(spelled);
  const words = clipWords(project, { start: start - AWAY, end: end + AWAY });
  const away = (moment: Moment) => Math.abs(moment.start - start);
  let nearest: Moment | undefined;
  words.forEach((first, at) => {
    const run = words.slice(at, at + letters.length);
    const isSame = letters.every(
      (word, index) => run[index] && spelled(run[index].text) === word,
    );
    if (isSame && (!nearest || away(first) < away(nearest)))
      nearest = {
        start: first.start,
        end: Math.max(...run.map(({ end }) => end)),
      };
  });
  return nearest;
}
const lookedUp = new WeakMap<
  readonly Bleep[],
  { for: unknown[]; bleeps: readonly Bleep[] }
>();
/**
 * What somebody has decided about single words. Those whose time was only an
 * estimate are looked for, because more may be known about that since then.
 */
export function decisionsOf(project: Captioned): readonly Bleep[] {
  const { bleeps = [], cues = [], words, waveform } = project;
  if (!bleeps.some(({ text }) => text)) return bleeps;
  const reasons = [cues, words, waveform];
  const last = lookedUp.get(bleeps);
  if (last?.for.every((reason, index) => reason === reasons[index]))
    return last.bleeps;
  const now = bleeps.map((bleep): Bleep => {
    const { text, start, end, of } = bleep;
    const before = of ? { start: of[0], end: of[1] } : { start, end };
    const said = text && whereSaid({ ...project, cues }, text, before);
    if (!said) return bleep;
    // It stays where somebody has moved it to.
    return of
      ? { ...bleep, of: [said.start, said.end] }
      : { ...bleep, ...said };
  });
  lookedUp.set(bleeps, { for: reasons, bleeps: now });
  return now;
}

/** Enough of the captions around one for a name that is in two of them. */
const CONTEXT = 4;
const orders = new WeakMap<readonly Cue[], Map<Cue, number>>();
function neighbours(cues: readonly Cue[], cue: Cue) {
  let order = orders.get(cues);
  if (!order) {
    order = new Map(cues.map((cue, index) => [cue, index]));
    orders.set(cues, order);
  }
  const index = order.get(cue);
  return index === undefined ? [] : [cues[index - 1], cues[index + 1]];
}

/** What decides about how a caption is read. */
export type Captioned = Bleeping &
  Pick<Project, "words"> &
  Partial<Pick<Project, "cues" | "waveform" | "parts">>;
const known = new WeakMap<Cue, { for: unknown[]; text: string }>();
/** What a caption says, with stars for what nobody gets to hear. */
export function shownCaption(project: Captioned, cue: Cue): string {
  if (project.bleepShown || !leavesOut(project)) return cue.text;
  const { bleep, bleepList, bleeps, words, cues = [], waveform } = project;
  const [before, after] = neighbours(cues, cue);
  const rules = rulesFor(project, cues);
  // Captions are drawn again and again, and hardly ever change.
  const reasons = [
    ...[bleep, bleepList, bleeps, words, waveform, before, after],
    rules?.languages.join(),
  ];
  const last = known.get(cue);
  if (last?.for.every((reason, index) => reason === reasons[index]))
    return last.text;
  const places = rules
    ? placesInCaption(
        cue.text,
        before?.text.split(/\s+/).slice(-CONTEXT).join(" "),
        after?.text.split(/\s+/).slice(0, CONTEXT).join(" "),
        rules,
      )
    : [];
  const text = starred(cue.text, decided(project, cue, places));
  known.set(cue, { for: reasons, text });
  return text;
}
/** All captions the same way: what anybody may read about a video. */
export function shownCaptions(
  project: Captioned & Pick<Project, "cues">,
): readonly Cue[] {
  if (project.bleepShown || !leavesOut(project)) return project.cues;
  return project.cues.map((cue) => {
    const text = shownCaption(project, cue);
    return text === cue.text ? cue : { ...cue, text };
  });
}
function placesInCaption(
  text: string,
  before = "",
  after = "",
  rules: Rules,
): Place[] {
  const lead = before && `${before} `;
  return placesIn(`${lead}${text} ${after}`, rules).flatMap((place) => {
    const from = Math.max(0, place.from - lead.length);
    const to = Math.min(text.length, place.to - lead.length);
    return to > from ? [{ ...place, from, to }] : [];
  });
}
/** The places in a caption after what somebody has decided about its words. */
function decided(project: Captioned, cue: Cue, places: Place[]): Place[] {
  const { cues = [], words, waveform } = project;
  const near = decisionsOf(project).filter(
    ({ start, end, of = [start, end] }) =>
      [[start, end], of].some(([from, to]) => from < cue.end && to > cue.start),
  );
  if (!near.length) return places;
  const written = wordsOf(cue.text);
  const exact = wordTimes(project, cue, written);
  // Nobody has said the words of a translation.
  if (translationOf(cue) || (!exact && wordsDuring(words, cue).length))
    return inOrder([...places, ...namesIn(cue.text, near, words)]);
  const times =
    exact ?? spreadSpeech(cue.start, cue.end, written, waveform?.quiet);
  let at = 0;
  const located = written.map((text, index): Located => {
    // A sign that belongs to a word can have a line of its own.
    const [from] = text.split(" ").map((part) => {
      const from = cue.text.indexOf(part, at);
      at = from + part.length;
      return from;
    });
    const [start, end] = times[index];
    return { start, end, from, to: at, text };
  });
  const decide = (moment: Moment) =>
    decisionOn(near, { ...moment, estimated: !exact });
  return inOrder([
    ...places.filter((place) => !decide(momentOf(place, located))?.off),
    ...located.flatMap(({ from, to, ...moment }): Place[] => {
      const decision = decide(moment);
      if (!decision || decision.off) return [];
      // Everybody may still know which swear word it was.
      const languages = languagesIn(cues);
      const swears = { swearing: "all", own: [], languages } as const;
      const kind = placesIn(moment.text, swears).length ? "swear" : "own";
      return [{ from, to, kind }];
    }),
  ]);
}
/**
 * A translation has other words than those that somebody has heard and chosen,
 * but names are the same in many languages.
 */
function namesIn(text: string, chosen: readonly Bleep[], words?: Word[]) {
  const names = chosen
    .filter(({ off }) => !off)
    .flatMap(({ start, end, of: [from, to] = [start, end], text = "" }) => {
      const heard = wordsDuring(words, { start: from, end: to });
      return heard.length ? heard.map(({ text }) => text) : wordsOf(text);
    })
    .filter((text) => /^\P{L}*\p{Lu}\p{L}{2}/u.test(text));
  return names.length
    ? placesIn(text, { swearing: undefined, own: names, languages: [] })
    : [];
}

/** A word that is said at some time, and where it is in a text. */
export type Located = Moment & Pick<Place, "from" | "to"> & { text: string };
/** When something in a text is said. */
export function momentOf(
  { from, to }: Pick<Place, "from" | "to">,
  words: readonly Located[],
): Moment {
  const said = words.filter((word) => word.from < to && word.to > from);
  /** A word without spaces around it can be a whole sentence. */
  const at = (word: Located, place: number, whole: number) =>
    hasUnspacedWords(word.text)
      ? word.start +
        ((word.end - word.start) *
          (Math.min(word.to, Math.max(word.from, place)) - word.from)) /
          (word.to - word.from)
      : whole;
  const [first, last] = [said[0], said[said.length - 1]];
  return { start: at(first, from, first.start), end: at(last, to, last.end) };
}

/** A title, or another text that goes with a video. */
export function shownText(
  project: Bleeping & Partial<Pick<Project, "cues">>,
  text: string,
): string {
  if (project.bleepShown || !leavesOut(project)) return text;
  const rules = rulesFor(project, project.cues ?? []);
  return rules ? starred(text, placesIn(text, rules)) : text;
}
