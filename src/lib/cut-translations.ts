import { translationOf } from "./caption-languages";
import { graphemes } from "./caption-layout";
import { wordsOf } from "./sentences";
import { shareOut } from "./share-out";
import type { Cue, Cut, Project } from "./types";
import { estimatedWordTimes, wordTimes } from "./word-times";

type Times = Array<[number, number]>;
/** What a caption says word by word, and what is seen of it. */
type Words = { said: string[]; tokens: string[] };
/** Letters of a translation, and the time in which somebody says the same. */
type Part = { from: number; to: number; start: number; end: number };

/** Words of a caption that are cut out of a clip, or not, one after another. */
function runsOf(
  { words }: Pick<Project, "words">,
  cue: Cue,
  cuts: readonly Cut[],
) {
  const said = wordsOf(cue.text);
  const times: Times =
    wordTimes({ words }, cue, said) ?? estimatedWordTimes(cue, said.length);
  const runs: { isCut: boolean; said: string; start: number; end: number }[] =
    [];
  times.forEach(([start, end], index) => {
    const middle = (start + end) / 2;
    const isCut = cuts.some((cut) => middle >= cut.start && middle < cut.end);
    const last = runs.at(-1);
    if (last?.isCut === isCut) {
      last.said += ` ${said[index]}`;
      last.end = end;
    } else runs.push({ isCut, said: said[index], start, end });
  });
  return runs;
}

function partsLeft(
  project: Pick<Project, "words">,
  cue: Cue,
  cuts: readonly Cut[],
): Part[] | undefined {
  const original = translationOf(cue);
  if (!original) return;
  const runs = runsOf(
    project,
    original.cue,
    // A translation has no sounds of its own where somebody hesitates.
    cuts.filter(({ kind }) => kind === "manual"),
  );
  const kept = runs.filter(({ isCut }) => !isCut);
  if (kept.length === runs.length) return;
  const letters = graphemes(wordsOf(cue.text).join(" "));
  const shares = shareOut(
    cue.text,
    runs.map(({ said }) => said),
    original.language,
  );
  let at = 0;
  const parts = runs.map(({ start, end }, index): Part => {
    if (letters[at] === " ") at++;
    const from = at;
    at += graphemes(shares[index]).length;
    return { from, to: at, start, end };
  });
  if (at <= letters.length) return parts.filter((_, at) => !runs[at].isCut);
  // Too few words to share are for all of it, so none of them can go alone.
  const [{ start }, { end }] = [kept[0], kept[kept.length - 1]];
  return [{ from: 0, to: letters.length, start, end }];
}

const known = new WeakMap<Cue, { for: unknown[]; parts?: Part[] }>();
/**
 * What is left of a translation when somebody cuts words out of the original.
 * Nobody knows which of its own words these are, so it is divided like that:
 * every part of the original has its share of it. Nothing where all of it is.
 */
export function leftOfTranslation(
  project: Pick<Project, "words">,
  cue: Cue,
  cuts: readonly Cut[],
  { said, tokens }: Words,
): (Words & { times: Times }) | undefined {
  let last = known.get(cue);
  // Captions are drawn again and again, and hardly ever change.
  if (last?.for[0] !== cuts || last.for[1] !== project.words) {
    const parts = partsLeft(project, cue, cuts);
    known.set(cue, (last = { for: [cuts, project.words], parts }));
  }
  const { parts } = last;
  if (!parts) return;
  const divide = (words: readonly string[]) => {
    const letters = graphemes(words.join(" "));
    return parts.map(({ from, to }) =>
      wordsOf(letters.slice(from, to).join("")),
    );
  };
  const left = divide(said);
  return {
    said: left.flat(),
    tokens: divide(tokens).flat(),
    times: parts.flatMap((part, at) =>
      estimatedWordTimes(part, left[at].length),
    ),
  };
}
