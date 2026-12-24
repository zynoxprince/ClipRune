import { hasWords } from "./caption-languages";
import type { LanguageName } from "./languages";
import {
  countWords,
  ENDS_SENTENCE,
  isPunctuated,
  joinCaptions,
  PAUSE,
} from "./sentences";
import { shareOut } from "./share-out";
import type { Clip, Cue, Project } from "./types";

/**
 * Captions are pieces of sentences, and a translator needs whole ones: the verb
 * may come last in one language and second in the other.
 */
export type Passage = {
  captions: readonly Cue[];
  /** What they say together, in one line. */
  text: string;
};

/** Longer ones are as good for a translator as two of them. */
const MOST_WORDS = 40;
/** Without any punctuation, a short silence says most about sentences. */
const UNPUNCTUATED = { pause: 0.4, words: 20 };

/** All captions, in passages that are said in one go by one person. */
export function passagesOf(cues: readonly Cue[]): Passage[] {
  const ordered = cues
    .filter(({ text }) => text.trim())
    .sort((a, b) => a.start - b.start);
  const { pause, words: most } = isPunctuated(ordered)
    ? { pause: PAUSE, words: MOST_WORDS }
    : UNPUNCTUATED;
  const groups: Cue[][] = [];
  let words = 0;
  for (const cue of ordered) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (
      last &&
      words < most &&
      !ENDS_SENTENCE.test(last.text) &&
      cue.speaker === last.speaker &&
      cue.start - last.end < pause
    )
      group!.push(cue);
    else {
      groups.push([cue]);
      words = 0;
    }
    words += countWords(cue.text);
  }
  return groups.map((captions) => ({
    captions,
    text: joinCaptions(captions.map(({ text }) => text)),
  }));
}

/** Whether a clip shows a caption, and not only a moment of it. */
export const isSeenIn =
  (clips: readonly Pick<Clip, "start" | "end">[]) =>
  ({ start, end }: Pick<Cue, "start" | "end">): boolean =>
    clips.some(
      (clip) =>
        Math.min(end, clip.end) - Math.max(start, clip.start) >
        Math.min(0.2, (end - start) / 2),
    );

/** Passages in which some captions are wanted. What clips say comes first. */
export function wantedPassages(
  cues: readonly Cue[],
  clips: readonly Pick<Clip, "start" | "end">[],
  isWanted: (cue: Cue) => boolean,
): Passage[] {
  const isSeen = isSeenIn(clips);
  const wanted = passagesOf(cues).filter(({ captions }) =>
    captions.some(isWanted),
  );
  const inClips = wanted.filter(({ captions }) => captions.some(isSeen));
  return [...inClips, ...wanted.filter((item) => !inClips.includes(item))];
}

/** What the captions of passages say, once somebody has translated these. */
export function sharedAmong(
  passages: readonly Passage[],
  /** As many as there are passages, or the first ones of them. */
  translated: readonly string[],
  language: LanguageName,
): Map<string, string> {
  const texts = new Map<string, string>();
  translated.forEach((text, at) => {
    const { captions } = passages[at];
    const shares = shareOut(
      text,
      captions.map((cue) => cue.text),
      language,
    );
    captions.forEach(({ id }, index) => {
      if (shares[index]) texts.set(id, shares[index]);
    });
  });
  return texts;
}

/** Passages in parts of not more than so many letters, one at the least. */
export function inParts(
  passages: readonly Passage[],
  letters: number,
): Passage[][] {
  const parts: Passage[][] = [];
  let sum = Infinity;
  for (const passage of passages) {
    sum += passage.text.length + 1;
    if (sum > letters) {
      parts.push([]);
      sum = passage.text.length + 1;
    }
    parts.at(-1)!.push(passage);
  }
  return parts;
}

type Captioned = Pick<Project, "cues" | "clips">;
/** Captions that can say something in another language. */
export type Words = {
  /** All of them, or only those of clips. */
  captions: Cue[];
  /** How many there are in the whole project, and in its clips. */
  count: { all: number; inClips: number };
};
export function wordsIn(
  { cues, clips }: Captioned,
  { onlyClips }: { onlyClips: boolean },
): Words {
  const all = cues.filter(hasWords);
  const inClips = all.filter(isSeenIn(clips));
  return {
    captions: onlyClips && inClips.length ? inClips : all,
    count: { all: all.length, inClips: inClips.length },
  };
}
/** The same along with whole sentences, as a translator needs them. */
export type Said = Words & { passages: Passage[] };
export function saidIn(
  project: Captioned,
  choice: { onlyClips: boolean },
): Said {
  const words = wordsIn(project, choice);
  const wanted = new Set(words.captions);
  const { cues, clips } = project;
  return {
    ...words,
    passages: wantedPassages(cues, clips, (cue) => wanted.has(cue)),
  };
}
/** What of it is still to be done. */
export function leftOf(
  { passages, captions }: Pick<Said, "passages" | "captions">,
  isOpen: (cue: Cue) => boolean,
): Pick<Said, "passages" | "captions"> {
  const open = new Set(captions.filter(isOpen));
  return {
    captions: [...open],
    passages: passages.filter(({ captions }) =>
      captions.some((cue) => open.has(cue)),
    ),
  };
}

/** Lines with something in them, as other translators give them back. */
export const linesOf = (text: string): string[] =>
  text
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** Two captions belong together if they share this much of the shorter one. */
const TOGETHER = 0.5;
/**
 * What the captions of another file say at the same time, which may be divided
 * in another way.
 */
export function saidMeanwhile(
  cues: readonly Cue[],
  others: readonly Cue[],
  language: LanguageName,
): Map<string, string> {
  const byStart = (a: Cue, b: Cue) => a.start - b.start;
  const own = cues.filter(({ text }) => text.trim()).sort(byStart);
  const theirs = others.filter(({ text }) => text.trim()).sort(byStart);
  const isPair = (a: Cue, b: Cue) =>
    Math.min(a.end, b.end) - Math.max(a.start, b.start) >=
    TOGETHER * Math.min(a.end - a.start, b.end - b.start);
  /** Captions that have some of the others in common, and all of these. */
  const groups: { captions: Cue[]; said: Cue[] }[] = [];
  let next = 0;
  for (const cue of own) {
    while (next < theirs.length && theirs[next].end <= cue.start) next++;
    const found: Cue[] = [];
    for (let at = next; theirs[at]?.start < cue.end; at++)
      if (isPair(cue, theirs[at])) found.push(theirs[at]);
    const last = groups.at(-1);
    if (last && found.some((other) => last.said.includes(other))) {
      last.captions.push(cue);
      last.said.push(...found.filter((other) => !last.said.includes(other)));
    } else if (found.length) groups.push({ captions: [cue], said: found });
  }
  return sharedAmong(
    groups.map(({ captions }) => ({ captions, text: "" })),
    groups.map(({ said }) => joinCaptions(said.map(({ text }) => text))),
    language,
  );
}
