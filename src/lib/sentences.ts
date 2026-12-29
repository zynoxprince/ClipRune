import type { Cue } from "./types";

export const ENDS_SENTENCE = /[.!?…。！？؟۔।॥]["'”’»)\]]*\s*$/u;
const SENTENCES = /[^.!?…。！？؟۔।॥]+(?:[.!?…。！？؟۔।॥]+["'”’»)\]]*|$)/gu;
/** A silence this long separates thoughts, whatever the punctuation says. */
export const PAUSE = 0.8;
/** Even a breathless speaker gets a break after this many words. */
const MAX_WORDS = 40;

export const spokenSentences = (text: string) =>
  (text.match(SENTENCES) ?? []).map((part) => part.trim()).filter(Boolean);

/** Signs that belong to the word before them, although a space is between. */
const CLOSES = /^[-–—…!?:;.,»”’"')\]%‰€°।॥۔؟،؛]+$/u;
/** Signs that belong to the word after them. */
const OPENS = /^[«“„‚‹([¿¡]+$/u;
const DASH = /^[-–—]+$/;
/**
 * The words of a text. A sign on its own is none: "wait – what", "50 %" and the
 * French "vraiment ?" have two words, or one.
 */
export function wordsOf(text: string): string[] {
  const words: string[] = [];
  let opening = "";
  for (const part of text.split(/\s+/).filter(Boolean)) {
    const last = words.at(-1);
    // Somebody else begins to speak after "Hi. – Hello."
    const answers = DASH.test(part) && !!last && ENDS_SENTENCE.test(last);
    if (last && !opening && !answers && CLOSES.test(part))
      words[words.length - 1] = `${last} ${part}`;
    else if (OPENS.test(part) || CLOSES.test(part)) opening += `${part} `;
    else {
      words.push(opening + part);
      opening = "";
    }
  }
  if (opening) words.push(opening.trim());
  return words;
}

const AROUND = /^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu;
/** A word without the signs around it. */
export const bareWord = (word: string) => word.replace(AROUND, "");

/** Letters of languages that put no spaces between words. */
const UNSPACED =
  /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])|[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;
/** How many words a text has. Without spaces between them, that is a guess. */
export function countWords(text: string): number {
  const words = wordsOf(text);
  let letters = 0;
  for (const [, sign] of text.matchAll(UNSPACED)) letters += sign ? 0.5 : 0.2;
  return Math.max(words.length, Math.round(letters));
}

/** Letters and signs between which a space would be a mistake. */
const UNSPACED_SIGNS =
  "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー・、。，；：！？「」『』（）]";
const NO_SPACE = new RegExp(
  `(?<=${UNSPACED_SIGNS})\\s+(?=${UNSPACED_SIGNS})`,
  "gu",
);
/** What captions say one after the other, as one line of text. */
export const joinCaptions = (texts: readonly string[]) =>
  texts.join(" ").replace(/\s+/g, " ").trim().replace(NO_SPACE, "");

/** The end of what was heard, with about as many letters as there is room for. */
export function lastSaid(
  chunks: readonly { text: string }[],
  room: number,
): string {
  let from = chunks.length;
  for (let length = 0; from > 0 && length < room; from--)
    length += chunks[from - 1].text.length;
  const said = joinCaptions(chunks.slice(from).map(({ text }) => text));
  if (said.length <= room * 1.5) return from > 0 ? `… ${said}` : said;
  // One long piece can say more than that, with or without spaces in it.
  const end = [...said].slice(-room).join("");
  return `… ${end.slice(end.indexOf(" ") + 1)}`;
}

/** Automatic captions often come without any punctuation to go by. */
export const isPunctuated = (cues: readonly Cue[]) =>
  cues.filter((cue) => ENDS_SENTENCE.test(cue.text)).length > cues.length * 0.1;

/**
 * Captions are cut to fit the screen; this puts their sentences back together.
 * Expects captions in order, and leaves those without punctuation alone.
 */
export function joinSentences(cues: readonly Cue[]): Cue[] {
  if (!isPunctuated(cues)) return [...cues];
  const joined: Cue[] = [];
  let unfinished = false;
  let length = 0;
  for (const cue of cues) {
    const last = joined[joined.length - 1];
    if (
      unfinished &&
      length < MAX_WORDS &&
      cue.speaker === last.speaker &&
      cue.start - last.end < PAUSE
    )
      joined[joined.length - 1] = {
        ...last,
        end: Math.max(last.end, cue.end),
        text: joinCaptions([last.text, cue.text]),
      };
    else {
      joined.push(cue);
      length = 0;
    }
    length += wordsOf(cue.text).length;
    unfinished = !ENDS_SENTENCE.test(cue.text);
  }
  return joined;
}
