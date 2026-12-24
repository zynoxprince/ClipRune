import type { LanguageName } from "./languages";
import { readSubtitles } from "./transcript";
import {
  linesOf,
  saidMeanwhile,
  sharedAmong,
  type Passage,
} from "./translate-captions";
import type { Cue } from "./types";

/** What somebody has brought back from another translator. */
export type PastedTranslation = {
  /** Says how well it fits. */
  message: string;
  isWrong?: boolean;
  /** Only once it fits: what captions say, by their ids, and which these are. */
  found?: { texts: Map<string, string>; captions: Cue[] };
};
const wrong = (message: string): PastedTranslation => ({
  message,
  isWrong: true,
});
/** Subtitles say when, so they need no lines that fit. */
export const areSubtitles = (text: string) => text.includes("-->");
const counted = (count: number, word: string) =>
  `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

function fromSubtitles(
  text: string,
  cues: readonly Cue[],
  language: LanguageName,
): PastedTranslation {
  let others: Cue[];
  try {
    others = readSubtitles(text).cues;
  } catch (error) {
    return wrong(
      error instanceof Error ? error.message : "This cannot be read.",
    );
  }
  const texts = saidMeanwhile(cues, others, language);
  if (!texts.size)
    return wrong(
      "Nothing in these subtitles is said at the same time as your captions.",
    );
  return {
    message: `These subtitles have a text for ${counted(texts.size, "caption")}.`,
    found: { texts, captions: cues.filter(({ id }) => texts.has(id)) },
  };
}

/**
 * Subtitles go to the captions that are seen at the same time. Anything else
 * has to have a line for every sentence that somebody has copied.
 */
export function readTranslation(
  text: string,
  {
    copied,
    cues,
    language,
  }: {
    copied: readonly Passage[];
    cues: readonly Cue[];
    language: LanguageName;
  },
): PastedTranslation {
  if (areSubtitles(text)) return fromSubtitles(text, cues, language);
  const lines = linesOf(text);
  if (!lines.length)
    return {
      message: "Every sentence has a line of its own. Keep it that way.",
    };
  if (lines.length !== copied.length)
    return wrong(
      `You copied ${counted(copied.length, "line")}, and this has ${lines.length.toLocaleString("en-US")}. Every sentence needs a line of its own.`,
    );
  if (lines.every((line, at) => line === copied[at].text))
    return {
      message: "This is what you copied. Paste it here once it is translated.",
    };
  return {
    message: `${counted(lines.length, "line")}, as many as you copied.`,
    found: {
      texts: sharedAmong(copied, lines, language),
      captions: copied.flatMap(({ captions }) => captions),
    },
  };
}
