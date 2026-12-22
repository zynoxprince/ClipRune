import { clipCues } from "./clip-subtitles";
import type { ClipRange } from "./cuts";
import { ENDS_SENTENCE, joinSentences, wordsOf } from "./sentences";
import { formatTime } from "./transcript";
import type { Cue, Project } from "./types";

/** Readers expect a new paragraph after a silence of this many seconds… */
const PARAGRAPH_PAUSE = 2;
/** …and with the next sentence once a paragraph has this many words. */
const PARAGRAPH_WORDS = 90;
/** Some captions have no sentences to go by. */
const LONGEST_PARAGRAPH = 140;
/** These are written without spaces, so joining captions must not add any. */
const UNSPACED =
  /(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、。])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu;

type Paragraph = { start: number; speaker?: number; text: string };

function paragraphsOf(cues: readonly Cue[]): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  let last: Cue | undefined;
  let words = 0;
  const ordered = cues
    .filter((cue) => cue.text.trim())
    .sort((a, b) => a.start - b.start);
  for (const sentence of joinSentences(ordered)) {
    const { start, speaker } = sentence;
    const text = sentence.text.replace(/\s+/g, " ").trim();
    const current = paragraphs[paragraphs.length - 1];
    if (
      last &&
      speaker === current.speaker &&
      start - last.end < PARAGRAPH_PAUSE &&
      (words < PARAGRAPH_WORDS ||
        (words < LONGEST_PARAGRAPH && !ENDS_SENTENCE.test(last.text)))
    )
      current.text += ` ${text}`;
    else {
      paragraphs.push({ start, speaker, text });
      words = 0;
    }
    words += wordsOf(text).length;
    last = sentence;
  }
  return paragraphs;
}

/** What is said, as text to read, quote or turn into an article. */
export function plainTranscript(
  cues: readonly Cue[],
  { times = false }: { times?: boolean } = {},
): string {
  const paragraphs = paragraphsOf(cues);
  const conversation = new Set(paragraphs.map(({ speaker }) => speaker)).size;
  return paragraphs
    .map(({ start, speaker, text }) =>
      [
        ...(times ? [`[${formatTime(start)}]`] : []),
        ...(conversation > 1 && speaker !== undefined
          ? [`Speaker ${speaker + 1}:`]
          : []),
        `${text.replace(UNSPACED, "")}\n`,
      ].join(" "),
    )
    .join("\n");
}

/** What is said in a finished clip, without the words that were cut. */
export const clipTranscript = (
  project: Pick<Project, "cues" | "words">,
  clip: ClipRange,
) => plainTranscript(clipCues(project, clip));
