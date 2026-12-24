import { chaptersLeft } from "./chapters";
import { outputDuration, sourceClock } from "./cuts";
import { countWords } from "./sentences";
import { newText, TEXT_LOOKS } from "./text-overlays";
import type { Clip, Project, TextOverlay } from "./types";

/** Seconds that titles stay, and for each word of a long one. */
const STAY = { least: 3, most: 6, word: 0.4 };
const staysFor = (title: string) =>
  Math.max(STAY.least, Math.min(STAY.most, countWords(title) * STAY.word));
/** High up, where they cover no face, and are not taken for captions. */
const USUAL: TextOverlay = {
  ...{ id: "", text: "", start: 0, end: 0, x: 50, y: 18, size: 6 },
  ...TEXT_LOOKS[0].look,
};
/** What ClipRune calls hellos and goodbyes. Nobody needs to read that. */
const SAYS_NOTHING = new Set(["", "Intro", "Outro"]);

/**
 * What the chapters of a clip are about, as texts on the picture: each of them
 * for a few seconds from where it begins. Those that are there already are left
 * out.
 */
export function chapterTexts(
  /** With the clip's own settings applied. */
  project: Project,
  clip: Clip,
  newId: () => string,
  /** Texts of one clip look alike, so this one's look is used again. */
  like = USUAL,
): TextOverlay[] {
  const at = sourceClock(clip);
  const chapters = chaptersLeft(project, clip);
  const texts: TextOverlay[] = [];
  for (const [index, { title, time }] of chapters.entries()) {
    const text = title.trim();
    if (SAYS_NOTHING.has(text)) continue;
    const next = chapters[index + 1]?.time ?? outputDuration(clip);
    // What it is about does not change where something was cut out.
    const start = at(time);
    const end = at(Math.min(next, time + staysFor(text)));
    const isThere = clip.texts?.some(
      (other) =>
        other.text.trim() === text && other.start < end && other.end > start,
    );
    if (isThere) continue;
    const look = { id: newId(), text, like: texts.at(-1) ?? like };
    texts.push({ ...newText(project, clip, start, look), start, end });
  }
  return texts;
}
