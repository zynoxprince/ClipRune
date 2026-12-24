import { asClipSays, clipCues, type Subtitled } from "./clip-subtitles";
import { joinSentences } from "./sentences";
import type { Clip } from "./types";
import { vocabularyOf } from "./vocabulary";

/** Few and fitting beats many. */
const TAGS = 5;
/** Beyond this many, only words that matter more than once are worth a tag. */
const SURE_TAGS = 3;
const LONGEST_TAG = 30;

const isAcronym = (word: string) => /^\p{Lu}[\p{Lu}\p{N}]+$/u.test(word);

/**
 * The words that say best what a clip is about, without a "#". This goes by
 * how words are used in the video, so it needs no dictionary and no network.
 */
export function topicTags(
  project: Subtitled,
  clip: Clip,
  title = clip.title,
): string[] {
  const { capitals, idiom, keysIn, topicOf, windows } = vocabularyOf(
    asClipSays(project, clip).cues,
  );
  const here = new Map<string, number>();
  for (const { text } of joinSentences(clipCues(project, clip)))
    for (const key of keysIn(text)) here.set(key, (here.get(key) ?? 0) + 1);
  const inTitle = new Set(keysIn(title));

  const ranked = [...here].flatMap(([key, count]) => {
    const topic = topicOf(key, count);
    if (!topic) return [];
    const { text: tag, isName, isPair, named } = topic;
    const letters = Array.from(tag).length;
    const shortest =
      isName && isAcronym(tag) ? 2 : /\p{ASCII}/u.test(tag) ? 4 : 3;
    if (letters < shortest || letters > LONGEST_TAG) return [];
    const known = capitals === "nouns" || !!idiom.announces;
    const rarity =
      windows > 1
        ? Math.log((windows + 1) / (topic.windows + 0.5)) /
          Math.log((windows + 1) / 1.5)
        : 1;
    const value =
      (1 + Math.log(count)) *
      (1 + Math.log(topic.count) / 4) *
      (isPair ? 2.2 : isName ? 1.6 : named ? 1.3 : 1) *
      (inTitle.has(key) ? 1.4 : 1) *
      (1 + Math.min(letters, 12) / 60) *
      // Glue words of other languages are only known by being everywhere.
      (known || isName ? 0.7 + 0.3 * rarity : rarity);
    const sure =
      (isName && capitals === "names") || count > 1 || inTitle.has(key);
    return [{ key, tag, value, sure }];
  });
  ranked.sort((a, b) => b.value - a.value);

  const tags: string[] = [];
  const taken = new Set<string>();
  for (const { key, tag, sure } of ranked) {
    // The parts of a name that was taken already add nothing.
    if (taken.has(key) || (tags.length >= SURE_TAGS && !sure)) continue;
    key.split(" ").forEach((part) => taken.add(part));
    tags.push(tag);
    if (tags.length === TAGS) break;
  }
  return tags;
}
