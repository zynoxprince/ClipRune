import { partRanges } from "./parts";
import type { Cue, Project, Word } from "./types";

type Range = { start: number; end: number };
export type Worded = Pick<Project, "words" | "parts" | "unwritten">;

/**
 * The videos of a source, and whether it is known when each of their words is
 * said. One that has come in later may still wait for its transcript, and so
 * may a voice that somebody has recorded over some of it.
 */
export function wordedParts({
  words = [],
  parts,
  unwritten = [],
}: Worded): (Range & { hasWords: boolean })[] {
  const ranges = partRanges({ parts, duration: Infinity });
  const hasWords = ranges.map(() => false);
  let at = 0;
  for (const { start } of words) {
    while (at > 0 && ranges[at].start > start) at--;
    while (ranges[at + 1]?.start <= start) at++;
    hasWords[at] = true;
  }
  return ranges.flatMap((video, index) => {
    const known = { hasWords: hasWords[index] };
    const pieces: (Range & { hasWords: boolean })[] = [];
    let from = video.start;
    if (known.hasWords)
      for (const voice of unwritten) {
        const inside = shared(voice, { start: from, end: video.end });
        if (!inside) continue;
        if (inside.start > from)
          pieces.push({ start: from, end: inside.start, ...known });
        pieces.push({ ...inside, hasWords: false });
        from = inside.end;
      }
    return from < video.end
      ? [...pieces, { start: from, end: video.end, ...known }]
      : pieces;
  });
}

/** Codecs can make a noise where a video without any sound begins or ends. */
const NEARLY = 0.2;
/** Whether there is nothing at all to hear in a range, as far as is known. */
export function isSilent(
  { waveform }: Pick<Project, "waveform">,
  { start, end }: Range,
): boolean {
  const { quiet = [], duration = 0 } = waveform ?? {};
  return quiet.some(
    ([from, to]) =>
      from - start < NEARLY && Math.min(end, duration) - to < NEARLY,
  );
}

/** What two ranges have in common, if there is anything. */
export function shared(a: Range, b: Range): Range | undefined {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return end > start ? { start, end } : undefined;
}

/**
 * What is said in each video of a range: word by word where that is known, and
 * otherwise caption by caption.
 */
export function saidIn(
  project: Worded & Pick<Project, "cues">,
  range: Range,
): (Range & { said: (Word | Cue)[] })[] {
  return wordedParts(project).flatMap(({ hasWords, ...part }) => {
    const inside = shared(part, range);
    if (!inside) return [];
    const said = (hasWords ? project.words! : project.cues).filter(
      ({ start, end }) => end > inside.start && start < inside.end,
    );
    return [{ ...inside, said }];
  });
}
