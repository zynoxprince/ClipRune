import { PROJECT_LIMITS } from "./project-limits";
import { countMatches, replaceWords } from "./replace-text";
import type { Clip, Cue } from "./types";
import { lettersOf } from "./word-likeness";

/**
 * Titles and posts are drafted from captions, so they have the same misheard
 * words. These are corrected along with the captions, unless somebody still
 * says them elsewhere: "there" can be right in a title where it was "their" in
 * one of the captions.
 */
export function correctClips(
  clips: readonly Clip[],
  /** The captions as they are now. */
  cues: readonly Cue[],
  corrected: readonly { said: string; written: string }[],
): Clip[] {
  const wrong = corrected
    .filter(
      ({ said, written }) =>
        !countMatches(cues, said, {
          wholeWords: true,
          // Some only have their capitals in the wrong places.
          matchCase: said.toLowerCase() === written.toLowerCase(),
        }),
    )
    .sort((a, b) => b.said.length - a.said.length);
  const right = (text: string, limit: number) => {
    const next = wrong.reduce(
      (text, { said, written }) => replaceWords(text, said, written),
      text,
    );
    return next.length > limit ? text : next;
  };
  /** They have no spaces, and mostly no capitals. */
  const rightTag = (tag: string) => {
    const letters = lettersOf(tag);
    const found = wrong.find(({ said }) => lettersOf(said) === letters);
    const next = found ? lettersOf(found.written) : letters;
    return next === letters ? tag : next;
  };
  return clips.map((clip) => {
    const { title, headline, post, texts } = clip;
    const next: Clip = {
      ...clip,
      title: right(title, PROJECT_LIMITS.clipTitleCharacters),
      ...(headline && {
        headline: right(headline, PROJECT_LIMITS.headlineCharacters),
      }),
      ...(post && {
        post: {
          title: right(post.title, PROJECT_LIMITS.postTitleCharacters),
          caption: right(post.caption, PROJECT_LIMITS.postCaptionCharacters),
          hashtags: post.hashtags.map(rightTag),
        },
      }),
      ...(texts && {
        texts: texts.map((item) => ({
          ...item,
          text: right(item.text, PROJECT_LIMITS.textCharacters),
        })),
      }),
    };
    return JSON.stringify(next) === JSON.stringify(clip) ? clip : next;
  });
}
