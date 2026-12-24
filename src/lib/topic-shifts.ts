/** Something that is said, as far as it tells where another topic begins. */
export type Passage = {
  start: number;
  /** What it is about. A word is always written the same way here. */
  words: readonly string[];
  /** Above 0 if it sounds like a beginning, and below if it does not. */
  opens: number;
};

/** How much less a word tells for being said often. With 1, all are equal. */
const RARITY = 0.8;
/** How firmly sections are held at the usual length. */
const PULL = 8;
/** No section gets this many times as long as usual. */
const LONGEST = 5;
/** Nobody looks for something shorter than that. */
export const SHORTEST_SECONDS = 10;

/**
 * Where a talk turns to something else: the places of the passages with which a
 * section begins. People say the same words again while they talk about one
 * thing. So a section is a good one if it has more of all the repeated words
 * than some other piece of this length would have by chance. The best sections
 * are looked for together, since one of them ends where the next one begins.
 */
export function topicShifts(
  passages: readonly Passage[],
  end: number,
  /** The usual length of a section in seconds. */
  typical: number,
): number[] {
  const counts = new Map<string, number>();
  for (const { words } of passages)
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  // Nothing can be learned from what is said only once.
  const repeated = [...counts].filter(([, count]) => count > 1);
  const numbers = new Map(repeated.map(([word], index) => [word, index]));
  const said = passages.map(({ words }) =>
    words.flatMap((word) => numbers.get(word) ?? []),
  );
  const weights = repeated.map(([, count]) => count ** -RARITY);
  const all = repeated.reduce((sum, [, count]) => sum + count, 0);
  /** What any two words are worth on average, wherever they are. */
  const chance =
    repeated.reduce((sum, [, count]) => sum + count ** (2 - RARITY), 0) /
    Math.max(1, all) ** 2;

  const startOf = (index: number) => passages[index]?.start ?? end;
  /** The best value of all sections up to a place, and where the last begins. */
  const best = new Float64Array(passages.length + 1).fill(-Infinity);
  const from = new Int32Array(passages.length + 1);
  best[0] = 0;
  const here = new Float64Array(repeated.length);
  for (let first = 0; first < passages.length; first++) {
    const before = best[first] + (first && passages[first].opens);
    let [pairs, words] = [0, 0];
    let last = first;
    for (; last < passages.length; last++) {
      if (startOf(last) - startOf(first) > typical * LONGEST) break;
      for (const word of said[last]) {
        pairs += here[word] * weights[word];
        here[word]++;
        words++;
      }
      const seconds = startOf(last + 1) - startOf(first);
      if (seconds < SHORTEST_SECONDS) continue;
      const value =
        before +
        pairs -
        ((words * (words - 1)) / 2) * chance -
        PULL * Math.log(seconds / typical) ** 2;
      if (value > best[last + 1]) {
        best[last + 1] = value;
        from[last + 1] = first;
      }
    }
    for (let index = first; index < last; index++)
      for (const word of said[index]) here[word] = 0;
  }
  const sections: number[] = [];
  for (let at = passages.length; at > 0; at = from[at])
    sections.unshift(from[at]);
  return sections;
}
